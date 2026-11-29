import { ScaffoldError } from "../client.js";
import type { AppEmailPurpose, AppEmailQueued, AppSession, AppSessionId, AppSessionInfo, AppUser, FormSubmitted, RecoveryCodes, SecondFactorNeeded, TotpSetup } from "../generated/types.js";
import { appUserCall, type AppUserCommand, type AppUserInput } from "./request.js";

/** Where the session is kept between visits. `localStorage` has this shape. */
export interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AppAuthOptions {
  /** The project whose app this is, like `prj_...`: `SCAFFOLD_PROJECT_ID` in the app's server. It is no secret. */
  projectId: string;
  /** Defaults to `https://scaffold.llc`. */
  baseUrl?: string;
  /** Defaults to the browser's `localStorage`. */
  storage?: SessionStorage;
}

export interface AuthSnapshot {
  /** False on the server and until the browser has read its stored session, so render nothing that depends on who is signed in. */
  isLoaded: boolean;
  /** The signed-in user's session. Its `expires_at` is by this device's clock. */
  session: AppSession | null;
  /** The token of the password reset link that opened this page, for `passwordReset`. */
  recoveryToken: string | null;
  /** Why the email link or Google sign-in that opened this page signed nobody in, like a link already used or a cancel at Google. */
  linkError: ScaffoldError | null;
  /** A sign-in of a user with two-factor on, waiting for the code from their authenticator app or a recovery code, for `signInVerify`. */
  challenge: SecondFactorNeeded | null;
}

/** A command's input without the project, which the provider names. */
type Fields<Command extends AppUserCommand> = Omit<AppUserInput<Command>, "project_id">;

// A token this close to its end may expire on the way to the app's server.
const REFRESH_MARGIN_SECONDS = 60;
const RETRY_MS = 30_000;
const PURPOSES: readonly string[] = ["confirmation", "magic_link", "recovery"] satisfies AppEmailPurpose[];
// What Google adds to the address it sends the browser back to.
const GOOGLE_PARAMS = ["state", "code", "error", "scope", "authuser", "prompt", "hd", "iss"];

const nowSeconds = () => Math.floor(Date.now() / 1000);
const fresh = (session: AppSession) => session.expires_at - REFRESH_MARGIN_SECONDS > nowSeconds();
/** Whether a refresh was refused for good: the session ended, or its project is gone. */
const ended = (error: unknown) => error instanceof ScaffoldError && [401, 403, 404].includes(error.status);

// Longer than a renewal takes on a working connection. Past it the holder is stuck, as a suspended tab can be.
const LOCK_WAIT_MS = 10_000;

/** Runs `task` while no other tab of this browser runs one under `name`, where it has Web Locks, and without the lock once its holder looks stuck. */
async function withLock<Result>(name: string, task: () => Promise<Result>): Promise<Result> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return task();
  let ran = false;
  const locked = () => {
    ran = true;
    return task();
  };
  try {
    return (await locks.request(name, { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, locked)) as Result;
  } catch (error) {
    if (ran) throw error;
    return task();
  }
}

/** The session of one app user in this browser: signs them in and out, keeps it across visits and tabs, and renews its access token. */
export class AppAuth {
  readonly #projectId: string;
  readonly #baseUrl: string;
  readonly #storage: SessionStorage | undefined;
  readonly #key: string;
  readonly #googleKey: string;
  readonly #listeners = new Set<() => void>();
  #snapshot: AuthSnapshot = { isLoaded: false, session: null, recoveryToken: null, linkError: null, challenge: null };
  #started = false;
  #opening: Promise<void> | undefined;
  #refreshing: Promise<AppSession | null> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: AppAuthOptions) {
    this.#projectId = options.projectId;
    this.#baseUrl = (options.baseUrl ?? "https://scaffold.llc").replace(/\/+$/, "");
    this.#storage = options.storage;
    this.#key = `scaffold.auth.${options.projectId}`;
    this.#googleKey = `scaffold.google.${options.projectId}`;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): AuthSnapshot => this.#snapshot;

  /** Reads the session an email link or an earlier visit left, then follows other tabs and renews the access token until the returned function is called. */
  start(): () => void {
    const onStorage = (event: StorageEvent) => {
      if (event.key === this.#key || event.key === null) this.#show(this.#stored());
    };
    // A sleeping device or a background tab can fire the timer late, so coming back checks the clock again.
    const onVisible = () => this.#arm();
    this.#started = true;
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    this.#opening ??= this.#open();
    this.#arm();
    return () => {
      this.#started = false;
      clearTimeout(this.#timer);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  /** Create a user with email and password. They are signed in once they confirm their address, with `verify` or the emailed link. */
  readonly signUp = (input: Fields<"app_auth.sign_up">): Promise<AppUser> => this.#call("app_auth.sign_up", input);

  /** Sign in with email and password. A user who has not confirmed their address is refused. Null for a user with two-factor on: `challenge` then waits for `signInVerify`, as after every sign-in of theirs. */
  readonly signIn = async (input: Fields<"app_auth.sign_in">): Promise<AppSession | null> => this.#begin(await this.#call("app_auth.sign_in", input));

  /** Finish the sign-in `challenge` waits on, with the code from the user's authenticator app or an unused recovery code. */
  readonly signInVerify = async ({ code }: { code: string }): Promise<AppSession> => {
    const { challenge } = this.#snapshot;
    if (!challenge) throw new TypeError("signInVerify needs a sign-in waiting for its code");
    try {
      return this.#keep(await this.#call("app_auth.sign_in_verify", { challenge: challenge.challenge, code }));
    } catch (error) {
      if (error instanceof ScaffoldError && error.type === "challenge_ended") this.#update({ challenge: null });
      throw error;
    }
  };

  /** Drop the sign-in `challenge` waits on, to sign in again from the start. */
  readonly signInCancel = (): void => this.#update({ challenge: null });

  /**
   * Send the browser to Google to sign in. Google sends it back to `redirectTo`, this page unless set, where the provider finishes the sign-in.
   * The project's auth settings and its Google client must both allow that page.
   */
  readonly signInWithGoogle = async ({ redirectTo }: { redirectTo?: string } = {}): Promise<void> => {
    const { url, flow } = await this.#call("app_auth.google_start", { redirect_to: redirectTo ?? window.location.origin + window.location.pathname });
    // Only the tab that started finishes, with this secret.
    window.sessionStorage.setItem(this.#googleKey, flow);
    window.location.assign(url);
  };

  /** Email a link and a 6-digit code that confirm an address, sign in without a password (`magic_link`) or reset a password (`recovery`). */
  readonly emailSend = (input: Fields<"app_auth.email_send">): Promise<AppEmailQueued> => this.#call("app_auth.email_send", input);

  /** Sign in with the address and code, or the link's token, of a confirmation or magic link email. Null when `challenge` waits for the user's two-factor code. */
  readonly verify = async (input: Fields<"app_auth.verify">): Promise<AppSession | null> => this.#begin(await this.#call("app_auth.verify", input));

  /** Set a new password with the address and code, or the link's token, of a recovery email, and sign in. Null when `challenge` waits for the user's two-factor code. */
  readonly passwordReset = async (input: Fields<"app_auth.password_reset">): Promise<AppSession | null> => this.#begin(await this.#call("app_auth.password_reset", input));

  /** Change the signed-in user's password, given the current one. Their other sessions end. */
  readonly passwordChange = async (input: Fields<"app_auth.password_change">): Promise<AppUser> => this.#call("app_auth.password_change", input, await this.#userToken("passwordChange"));

  /** Every place the signed-in user is signed in, marking this browser's session as `current`. */
  readonly sessionList = async (): Promise<AppSessionInfo[]> => this.#call("app_auth.session_list", {}, await this.#userToken("sessionList"));

  /** End one of the signed-in user's sessions, like one on a lost device. Ending this browser's own signs out here. */
  readonly sessionRevoke = async (sessionId: AppSessionId): Promise<void> => {
    if (sessionId === this.#snapshot.session?.session_id) return this.signOut();
    await this.#call("app_auth.session_revoke", { session_id: sessionId }, await this.#userToken("sessionRevoke"));
  };

  /** Change the name Scaffold holds for the signed-in user. Every hook shows the new name at once. */
  readonly accountUpdate = async (input: Fields<"app_auth.account_update">): Promise<AppUser> => {
    const user = await this.#call("app_auth.account_update", input, await this.#userToken("accountUpdate"));
    const { session } = this.#snapshot;
    if (session) this.#save({ ...session, user });
    return user;
  };

  /** Start turning on two-factor: a new secret for the user to add to their authenticator app. Sign-in changes only once `totpConfirm` takes a code from the app. */
  readonly totpSetup = async (): Promise<TotpSetup> => this.#call("app_auth.totp_setup", {}, await this.#userToken("totpSetup"));

  /** Turn on two-factor with a code from the app and the user's password, if they have one. Answers 10 recovery codes, shown only this once. */
  readonly totpConfirm = async (input: Fields<"app_auth.totp_confirm">): Promise<RecoveryCodes> => {
    const codes = await this.#call("app_auth.totp_confirm", input, await this.#userToken("totpConfirm"));
    this.#keepUser({ two_factor: true });
    return codes;
  };

  /** Turn off two-factor with a code from the app or an unused recovery code. */
  readonly totpRemove = async (input: Fields<"app_auth.totp_remove">): Promise<void> => {
    await this.#call("app_auth.totp_remove", input, await this.#userToken("totpRemove"));
    this.#keepUser({ two_factor: false });
  };

  /** Replace the user's recovery codes, with a code from the app or an unused recovery code. The old ones stop working. */
  readonly recoveryCodesRegenerate = async (input: Fields<"app_auth.recovery_codes_regenerate">): Promise<RecoveryCodes> => this.#call("app_auth.recovery_codes_regenerate", input, await this.#userToken("recoveryCodesRegenerate"));

  /** Delete the signed-in user's account for good, with their password when they have one, and end the session here. One without a password must have signed in in the last 10 minutes. */
  readonly accountDelete = async (input: Fields<"app_auth.account_delete"> = {}): Promise<void> => {
    await this.#call("app_auth.account_delete", input, await this.#userToken("accountDelete"));
    this.#save(null);
  };

  /** End the session here and at Scaffold. It ends here even when Scaffold cannot be reached. */
  readonly signOut = async (): Promise<void> => {
    try {
      const token = await this.getToken();
      if (token !== null) await this.#call("app_auth.sign_out", {}, token);
    } catch (error) {
      if (!(error instanceof ScaffoldError)) throw error;
    } finally {
      this.#save(null);
    }
  };

  /** The signed-in user's access token for a call to your own server, renewed first when it is about to expire. Null when signed out. */
  readonly getToken = async (): Promise<string | null> => {
    await this.#opening;
    const session = this.#snapshot.isLoaded ? this.#snapshot.session : this.#stored();
    if (!session) return null;
    return (fresh(session) ? session : await this.#refresh())?.access_token ?? null;
  };

  /** Keeps what a visitor filled in to one of the project's site forms, like `waitlist`. Anyone may send one, signed in or not. */
  readonly formSubmit = (input: Fields<"form.submit">): Promise<FormSubmitted> => this.#call("form.submit", input);

  #call<Command extends AppUserCommand>(command: Command, fields: Fields<Command>, accessToken?: string) {
    return appUserCall(this.#baseUrl, command, { ...fields, project_id: this.#projectId } as unknown as AppUserInput<Command>, accessToken);
  }

  async #userToken(method: string): Promise<string> {
    const token = await this.getToken();
    if (token === null) throw new TypeError(`${method} needs a signed-in user`);
    return token;
  }

  /** A person proved who they are, which settles whatever the link that opened the page left. A user with two-factor on signs in once `signInVerify` brings their code. */
  #begin(answer: AppSession | SecondFactorNeeded): AppSession | null {
    if ("challenge" in answer) {
      this.#update({ recoveryToken: null, linkError: null, challenge: answer });
      return null;
    }
    this.#snapshot = { ...this.#snapshot, recoveryToken: null, linkError: null };
    return this.#keep(answer);
  }

  #update(changes: Partial<AuthSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    for (const listener of this.#listeners) listener();
  }

  /** Shows a change to the signed-in user at once, before their next token carries it. */
  #keepUser(changes: Partial<AppUser>): void {
    const { session } = this.#snapshot;
    if (session) this.#save({ ...session, user: { ...session.user, ...changes } });
  }

  /** Keeps a session Scaffold just answered, timed by this device's clock, which may differ from Scaffold's. */
  #keep(session: AppSession): AppSession {
    this.#snapshot = { ...this.#snapshot, challenge: null };
    const timed = { ...session, expires_at: nowSeconds() + session.expires_in };
    this.#save(timed);
    return timed;
  }

  async #open(): Promise<void> {
    const link = this.#takeLink();
    const google = this.#takeGoogle();
    if (link?.purpose === "recovery") this.#snapshot = { ...this.#snapshot, recoveryToken: link.token };
    else if (link || google) {
      try {
        if (link) await this.verify(link);
        else this.#begin(await this.#call("app_auth.google_finish", google!));
        return;
      } catch (error) {
        // Whatever went wrong, the page still opens: signed out, or with the session it had.
        this.#snapshot = { ...this.#snapshot, linkError: error instanceof ScaffoldError ? error : null };
      }
    }
    const stored = this.#stored();
    // A spent access token would fail at the app's server, so its session shows once it is renewed.
    if (stored && !fresh(stored)) await this.#renew();
    else this.#show(stored);
  }

  /** The proof an auth email's link put in the address, taken out so it reaches no history entry or Referer header. */
  #takeLink(): { purpose: AppEmailPurpose; token: string } | undefined {
    const url = new URL(window.location.href);
    const token = url.searchParams.get("token");
    const purpose = url.searchParams.get("type");
    if (!token || purpose === null || !PURPOSES.includes(purpose)) return undefined;
    url.searchParams.delete("token");
    url.searchParams.delete("type");
    window.history.replaceState(window.history.state, "", url);
    return { purpose: purpose as AppEmailPurpose, token };
  }

  /** Google's answer in the address, when this tab started the trip it ends, taken out like an email link's proof. */
  #takeGoogle(): Fields<"app_auth.google_finish"> | undefined {
    const url = new URL(window.location.href);
    const state = url.searchParams.get("state");
    let flow: string | null = null;
    try {
      flow = window.sessionStorage.getItem(this.#googleKey);
    } catch {
      return undefined;
    }
    if (state === null || flow === null) return undefined;
    window.sessionStorage.removeItem(this.#googleKey);
    const answer = { flow, state, code: url.searchParams.get("code"), error: url.searchParams.get("error") };
    for (const name of GOOGLE_PARAMS) url.searchParams.delete(name);
    window.history.replaceState(window.history.state, "", url);
    return answer;
  }

  // Each refresh token works once, and Scaffold answers one presented twice with a second pair that
  // spends the first. So callers share one renewal, and tabs take turns and reuse what the last one stored.
  #refresh(): Promise<AppSession | null> {
    this.#refreshing ??= withLock(this.#key, async () => {
      const held = this.#stored() ?? this.#snapshot.session;
      // Another tab renewed it, or signed out, while this one waited.
      if (!held || fresh(held)) {
        this.#show(held);
        return held;
      }
      try {
        return this.#keep(await this.#call("app_auth.token_refresh", { refresh_token: held.refresh_token }));
      } catch (error) {
        if (!ended(error)) throw error;
        this.#save(null);
        return null;
      }
    }).finally(() => {
      this.#refreshing = undefined;
    });
    return this.#refreshing;
  }

  /** Renews in the background. When Scaffold cannot be reached the session stays as it was and the next try comes later. */
  readonly #renew = async (): Promise<void> => {
    try {
      await this.#refresh();
    } catch {
      if (!this.#snapshot.isLoaded) this.#show(this.#stored());
      this.#arm(RETRY_MS);
    }
  };

  /** Sets the timer that renews the access token a minute before it expires, or in `delay` ms. */
  #arm(delay?: number): void {
    clearTimeout(this.#timer);
    const { session } = this.#snapshot;
    if (!this.#started || !session) return;
    this.#timer = setTimeout(this.#renew, delay ?? Math.max(0, (session.expires_at - REFRESH_MARGIN_SECONDS) * 1000 - Date.now()));
  }

  #store(): SessionStorage | undefined {
    try {
      return this.#storage ?? (typeof window === "undefined" ? undefined : window.localStorage);
    } catch {
      return undefined;
    }
  }

  #stored(): AppSession | null {
    try {
      const session = JSON.parse(this.#store()?.getItem(this.#key) ?? "null") as Partial<AppSession> | null;
      const whole = typeof session?.access_token === "string" && typeof session.refresh_token === "string" && typeof session.expires_at === "number" && typeof session.user === "object";
      return whole ? (session as AppSession) : null;
    } catch {
      return null;
    }
  }

  #save(session: AppSession | null): void {
    try {
      if (session) this.#store()?.setItem(this.#key, JSON.stringify(session));
      else this.#store()?.removeItem(this.#key);
    } catch {
      // Storage is full or blocked, as in some private windows: the session lasts until the page closes.
    }
    this.#show(session);
  }

  #show(session: AppSession | null): void {
    const { isLoaded, session: shown } = this.#snapshot;
    const sameUser = JSON.stringify(shown?.user) === JSON.stringify(session?.user);
    if (!isLoaded || shown?.access_token !== session?.access_token || !sameUser) {
      this.#snapshot = { ...this.#snapshot, isLoaded: true, session };
      for (const listener of this.#listeners) listener();
    }
    this.#arm();
  }
}
