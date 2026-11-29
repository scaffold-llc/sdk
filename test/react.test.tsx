// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CheckoutButton, ConfirmDialog, ContactForm, CustomerPortalButton, FileUpload, LiveList, PlanGate, PricingTable, Protect, ScaffoldProvider, SignedIn, SignedOut, SignIn, SignUp, Toaster, useAuth, useChannel, UserButton, UserProfile, useToast, WaitlistForm, type AppSession, type Auth, type RealtimeEvent, type ToastApi } from "../src/react/index.js";

const PROJECT = "prj_01jbz6b3d5f7h9k1m3n5q7s9t1";
const KEY = `scaffold.auth.${PROJECT}`;
const AUTH = `https://scaffold.llc/v1/projects/${PROJECT}/auth`;

interface Sent {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

let sent: Sent[];
let answers: (Response | Error)[];
/** Writes an event to every realtime stream the page holds open. */
let publish: (event: RealtimeEvent) => void;
let auth: Auth;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const refused = (status: number, type: string) => json({ error: { type, message: `${type} happened` } }, status);

/** A session whose access token expires `expiresIn` seconds from now. */
function session(accessToken: string, expiresIn = 3600): AppSession {
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    refresh_token: `sar_${accessToken}`,
    session_id: "ase_01jbz6c4e6g8j0k2m4n6p8r0s2",
    user: { id: "usr_01jbz6d5f7h9k1m3n5q7s9t1v3", project_id: PROJECT, email: "ada@pinecrest.example", name: "Ada", has_password: true, email_confirmed_at: "2026-11-04T09:30:00Z", created_at: "2026-11-04T09:30:00Z", roles: [], two_factor: false },
  };
}

function Who() {
  auth = useAuth();
  if (!auth.isLoaded) return <p>loading</p>;
  return <p>{auth.user?.email ?? "signed out"}</p>;
}

const open = () =>
  render(
    <ScaffoldProvider projectId={PROJECT}>
      <Who />
    </ScaffoldProvider>,
  );

const page = (children: ReactNode) => render(<ScaffoldProvider projectId={PROJECT}>{children}</ScaffoldProvider>);

/** A session of a user who signs in only by emailed link or Google. */
const passwordless = (accessToken: string): AppSession => ({ ...session(accessToken), user: { ...session(accessToken).user, has_password: false } });

/** Stands in for the browser's modal dialogs, which jsdom lacks, until the returned function puts it back. */
function stubDialogs() {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
  };
  return () => {
    delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal;
    delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).close;
  };
}
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  sent = [];
  answers = [];
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  publish = (event) => streams.forEach((stream) => stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}

`)));
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
    sent.push({ method: init.method ?? "GET", url: String(url), authorization: new Headers(init.headers).get("Authorization"), body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    if (String(url).includes("/realtime/channels/")) {
      // Stays open until the page closes it, as Scaffold's does.
      const start = (stream: ReadableStreamDefaultController<Uint8Array>) => {
        streams.add(stream);
        init.signal!.addEventListener("abort", () => (streams.delete(stream), stream.error(new DOMException("closed", "AbortError"))));
      };
      return new Response(new ReadableStream({ start }), { headers: { "Content-Type": "text/event-stream" } });
    }
    const answer = answers.shift() ?? json({});
    if (answer instanceof Error) throw answer;
    return answer;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

test("signing in shows the user, and the next visit still does without asking Scaffold", async () => {
  open();
  await screen.findByText("signed out");
  answers.push(json(session("first")));
  await act(() => auth.signIn({ email: "ada@pinecrest.example", password: "correct horse battery" }));
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-in`, authorization: null, body: { email: "ada@pinecrest.example", password: "correct horse battery" } }]);
  await screen.findByText("ada@pinecrest.example");

  cleanup();
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(sent).toHaveLength(1);
});

test("an access token about to expire is renewed once, however many ask for it together", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.setItem(KEY, JSON.stringify(session("old", 90)));
  open();
  await screen.findByText("ada@pinecrest.example");
  vi.setSystemTime(Date.now() + 45_000);
  answers.push(json(session("new")));
  const tokens = await act(() => Promise.all([auth.getToken(), auth.getToken()]));
  expect(tokens).toEqual(["new", "new"]);
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/token`, authorization: null, body: { refresh_token: "sar_old" } }]);
  expect(JSON.parse(localStorage.getItem(KEY)!).refresh_token).toBe("sar_new");
});

test("two tabs whose token expires at the same moment renew it once", async () => {
  let turn = Promise.resolve();
  const request = (_name: string, _options: LockOptions, task: () => Promise<unknown>) => {
    const result = turn.then(task);
    turn = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  vi.stubGlobal("navigator", { locks: { request } });
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.setItem(KEY, JSON.stringify(session("old", 90)));
  open();
  const here = auth;
  open();
  await waitFor(() => expect(screen.getAllByText("ada@pinecrest.example")).toHaveLength(2));
  vi.setSystemTime(Date.now() + 45_000);
  answers.push(json(session("new")));
  const tokens = await act(() => Promise.all([here.getToken(), auth.getToken()]));
  expect(tokens).toEqual(["new", "new"]);
  expect(sent).toHaveLength(1);
});

test("a session Scaffold ended signs the user out", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("old", -10)));
  answers.push(refused(403, "forbidden"));
  open();
  await screen.findByText("signed out");
  expect(localStorage.getItem(KEY)).toBeNull();
});

test("a session stays while Scaffold cannot be reached", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("old", -10)));
  answers.push(new TypeError("fetch failed"));
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(JSON.parse(localStorage.getItem(KEY)!).refresh_token).toBe("sar_old");
});

test("a magic link in the address signs its user in and leaves the address without its token", async () => {
  window.history.replaceState(null, "", "/welcome?token=one-time&type=magic_link&plan=pro");
  answers.push(json(session("linked")));
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "magic_link", token: "one-time" } }]);
  expect(window.location.pathname + window.location.search).toBe("/welcome?plan=pro");
});

test("a password reset link's token waits for the new password", async () => {
  window.history.replaceState(null, "", "/?token=one-time&type=recovery");
  open();
  await screen.findByText("signed out");
  expect(auth.recoveryToken).toBe("one-time");
  expect(sent).toEqual([]);
  expect(window.location.search).toBe("");
});

test("signing out in another tab signs out here", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("shared")));
  open();
  await screen.findByText("ada@pinecrest.example");
  localStorage.removeItem(KEY);
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY })));
  await screen.findByText("signed out");
});

test("signing out ends the session at Scaffold with the user's token, and here", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  open();
  await screen.findByText("ada@pinecrest.example");
  await act(() => auth.signOut());
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-out`, authorization: "Bearer mine", body: {} }]);
  await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());
  await screen.findByText("signed out");
});

test("a user renames themself, then deletes their account with their password and is signed out", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  open();
  await screen.findByText("ada@pinecrest.example");
  answers.push(json({ ...session("mine").user, name: "Ada L." }));
  await act(() => auth.accountUpdate({ name: "Ada L." }));
  expect(auth.user?.name).toBe("Ada L.");
  await act(() => auth.accountDelete({ current_password: "a long passphrase" }));
  expect(sent).toEqual([
    { method: "PATCH", url: `${AUTH}/user`, authorization: "Bearer mine", body: { name: "Ada L." } },
    { method: "POST", url: `${AUTH}/user/delete`, authorization: "Bearer mine", body: { current_password: "a long passphrase" } },
  ]);
  await screen.findByText("signed out");
});

test("signing up asks for the emailed code, which signs the user in", async () => {
  page(
    <>
      <SignedOut>
        <SignUp />
      </SignedOut>
      <SignedIn>
        <p>welcome</p>
      </SignedIn>
    </>,
  );
  await screen.findByRole("heading", { name: "Create your account" });
  fill("Name", "Ada");
  fill("Email", "ada@pinecrest.example");
  fill("Password", "correct horse battery");
  answers.push(json(session("unused").user));
  press("Sign up");
  await screen.findByRole("heading", { name: "Check your email" });
  fill("Code", "123456");
  answers.push(json(session("confirmed")));
  press("Continue");
  await screen.findByText("welcome");
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/sign-up`, authorization: null, body: { email: "ada@pinecrest.example", password: "correct horse battery", name: "Ada" } },
    { method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "confirmation", email: "ada@pinecrest.example", code: "123456" } },
  ]);
  expect(screen.queryByRole("heading")).toBeNull();
});

test("Continue with Google keeps this tab's flow secret, and the page Google sends back to finishes the sign-in", async () => {
  page(<SignIn google />);
  answers.push(json({ url: "/#google-consent", flow: "agf_secret", expires_at: "2026-11-29T10:00:00Z" }));
  fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
  await waitFor(() => expect(window.location.hash).toBe("#google-consent"));
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/google/start`, authorization: null, body: { redirect_to: `${window.location.origin}/` } }]);

  cleanup();
  window.history.replaceState(null, "", "/?state=st_1&code=c_1&scope=email&authuser=0");
  answers.push(json(session("google")));
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(sent[1]).toEqual({ method: "POST", url: `${AUTH}/google/finish`, authorization: null, body: { flow: "agf_secret", state: "st_1", code: "c_1", error: null } });
  expect([window.location.search, sessionStorage.length]).toEqual(["", 0]);
});

test("a refused sign-in says why in Scaffold's words", async () => {
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Sign in" });
  fill("Email", "ada@pinecrest.example");
  fill("Password", "wrong horse battery");
  answers.push(json({ error: { type: "forbidden", message: "forbidden: the email or password is wrong" } }, 403));
  press("Sign in");
  expect((await screen.findByRole("alert")).textContent).toBe("The email or password is wrong.");
});

test("the right password of an unconfirmed address asks for the confirmation code, which signs the user in", async () => {
  const onSignIn = vi.fn();
  page(<SignIn onSignIn={onSignIn} />);
  await screen.findByRole("heading", { name: "Sign in" });
  fill("Email", "ada@pinecrest.example");
  fill("Password", "correct horse battery");
  const message = "forbidden: confirm the email first, through the link or code of its confirmation email";
  answers.push(json({ error: { type: "forbidden", message, details: { reason: "email_not_confirmed" } } }, 403));
  press("Sign in");
  await screen.findByRole("heading", { name: "Confirm your email" });
  expect(screen.queryByRole("alert")).toBeNull();
  fill("Code", "123456");
  answers.push(json(session("confirmed")));
  press("Continue");
  await waitFor(() => expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ access_token: "confirmed" })));
  expect(sent[1]).toEqual({ method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "confirmation", email: "ada@pinecrest.example", code: "123456" } });
});

test("an emailed code signs in without a password, and its link opens the page the app names", async () => {
  const onSignIn = vi.fn();
  page(<SignIn redirectTo="https://pinecrest.example/welcome" onSignIn={onSignIn} />);
  await screen.findByRole("heading", { name: "Sign in" });
  press("Email me a code instead");
  fill("Email", "ada@pinecrest.example");
  press("Email me a code");
  await screen.findByRole("heading", { name: "Check your email" });
  fill("Code", "654321");
  answers.push(json(session("by-code")));
  press("Continue");
  await waitFor(() => expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ access_token: "by-code" })));
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/email`, authorization: null, body: { email: "ada@pinecrest.example", purpose: "magic_link", redirect_to: "https://pinecrest.example/welcome" } },
    { method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "magic_link", email: "ada@pinecrest.example", code: "654321" } },
  ]);
});

test("a forgotten password is reset with the emailed code", async () => {
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Sign in" });
  press("Forgot password?");
  fill("Email", "ada@pinecrest.example");
  press("Email me a reset code");
  await screen.findByRole("heading", { name: "Set a new password" });
  expect(screen.getByLabelText("Code")).toHaveProperty("value", "");
  fill("Code", "246810");
  fill("New password", "another horse battery");
  answers.push(json(session("reset")));
  press("Set password and sign in");
  await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/email`, authorization: null, body: { email: "ada@pinecrest.example", purpose: "recovery" } },
    { method: "POST", url: `${AUTH}/password-reset`, authorization: null, body: { email: "ada@pinecrest.example", code: "246810", password: "another horse battery" } },
  ]);
});

test("a user with two-factor on signs in with the code from their authenticator app", async () => {
  const onSignIn = vi.fn();
  page(<SignIn onSignIn={onSignIn} />);
  await screen.findByRole("heading", { name: "Sign in" });
  fill("Email", "ada@pinecrest.example");
  fill("Password", "correct horse battery");
  answers.push(json({ challenge: "sac_waiting", expires_at: "2026-11-29T10:10:00Z", expires_in: 600, factors: ["totp"], passkey: null }));
  press("Sign in");
  await screen.findByRole("heading", { name: "Enter your code" });
  expect(onSignIn).not.toHaveBeenCalled();
  fill("Code", "135790");
  answers.push(json(session("second")));
  press("Continue");
  await waitFor(() => expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ access_token: "second" })));
  expect(sent[1]).toEqual({ method: "POST", url: `${AUTH}/sign-in/verify`, authorization: null, body: { challenge: "sac_waiting", code: "135790" } });
  expect(screen.queryByRole("heading")).toBeNull();
});

test("a password reset link asks only for the new password", async () => {
  window.history.replaceState(null, "", "/sign-in?token=one-time&type=recovery");
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Set a new password" });
  expect(screen.queryByLabelText("Code")).toBeNull();
  fill("New password", "another horse battery");
  answers.push(json(session("reset")));
  press("Set password and sign in");
  await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/password-reset`, authorization: null, body: { token: "one-time", password: "another horse battery" } }]);
});

test("a role gate shows its children only to a user with the role, and its fallback to anyone else once known", async () => {
  const gates = (
    <>
      <Protect role="pro" fallback={<p>upgrade</p>}>
        <p>pro tools</p>
      </Protect>
      <Protect role="admin" fallback={<p>admins only</p>}>
        <p>admin panel</p>
      </Protect>
    </>
  );
  const pro = session("pro");
  localStorage.setItem(KEY, JSON.stringify({ ...pro, user: { ...pro.user, roles: ["pro"] } }));
  page(gates);
  await screen.findByText("pro tools");
  screen.getByText("admins only");
  expect(screen.queryByText("admin panel")).toBeNull();

  cleanup();
  localStorage.clear();
  page(gates);
  await screen.findByText("upgrade");
  screen.getByText("admins only");
});

test("a theme object gives each component the brand colour with readable text on it, the radius and the font", async () => {
  const button = async (accent: string) => {
    cleanup();
    render(
      <ScaffoldProvider projectId={PROJECT} theme={{ mode: "dark", accent, radius: 4, font: "Georgia, serif" }}>
        <CheckoutButton priceId="price_pro" />
      </ScaffoldProvider>,
    );
    return (await screen.findByRole("button", { name: "Subscribe" })).closest<HTMLElement>(".scaffold-ui")!;
  };
  const yellow = await button("#facc15");
  expect(yellow.dataset.scaffoldTheme).toBe("dark");
  expect(["--scaffold-accent", "--scaffold-on-accent", "--scaffold-radius-md", "--scaffold-radius-lg", "--scaffold-font"].map((name) => yellow.style.getPropertyValue(name))).toEqual(["#facc15", "#18181b", "4px", "6px", "Georgia, serif"]);
  expect((await button("#0f766e")).style.getPropertyValue("--scaffold-on-accent")).toBe("#ffffff");
});

test("a toast stays its time, longer while the pointer is on it, and closes on its action or Dismiss", () => {
  vi.useFakeTimers();
  let toasts!: ToastApi;
  function Notes() {
    toasts = useToast();
    return null;
  }
  page(
    <>
      <Notes />
      <Toaster />
    </>,
  );
  act(() => void toasts.toast("Saved"));
  act(() => vi.advanceTimersByTime(4000));
  const region = screen.getByRole("region", { name: "Notifications" });
  fireEvent.pointerEnter(region);
  act(() => vi.advanceTimersByTime(10_000));
  expect(screen.queryByText("Saved")).not.toBeNull();
  fireEvent.pointerLeave(region);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.queryByText("Saved")).toBeNull();

  const undo = vi.fn();
  act(() => void toasts.toast("Could not save", { tone: "danger" }));
  act(() => void toasts.toast("Note deleted", { action: { label: "Undo", onClick: undo } }));
  expect(screen.getByRole("alert").textContent).toContain("Could not save");
  press("Undo");
  expect(undo).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Note deleted")).toBeNull();
  press("Dismiss");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a confirm dialog asks first, says why its action failed and stays, and closes once it succeeds", async () => {
  const restore = stubDialogs();
  const remove = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
  function Note() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Delete note</button>
        <ConfirmDialog open={open} onOpenChange={setOpen} title="Delete this note?" confirmLabel="Delete" danger onConfirm={remove} />
      </>
    );
  }
  try {
    page(<Note />);
    press("Delete note");
    const dialog = screen.getByRole("dialog", { name: "Delete this note?" }) as HTMLDialogElement;
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(remove).not.toHaveBeenCalled();

    press("Delete note");
    press("Delete");
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong. Try again.");
    expect(dialog.open).toBe(true);
    press("Delete");
    await waitFor(() => expect(dialog.open).toBe(false));
    expect(remove).toHaveBeenCalledTimes(2);
  } finally {
    restore();
  }
});

test("the user button shows who is signed in and signs them out", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(
    <>
      <UserButton />
      <SignedOut>
        <p>signed out</p>
      </SignedOut>
    </>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Account: Ada" }));
  screen.getByText("ada@pinecrest.example");
  press("Sign out");
  await screen.findByText("signed out");
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-out`, authorization: "Bearer mine", body: {} }]);
  expect(screen.queryByRole("button")).toBeNull();
});

const SESSIONS = [
  { id: "ase_01older", current: false, started_at: "2026-11-01T08:00:00Z" },
  { id: session("mine").session_id, current: true, started_at: "2026-11-20T08:00:00Z" },
  { id: "ase_01newer", current: false, started_at: "2026-11-25T08:00:00Z" },
];

test("the account card lists where the user is signed in, this browser first, and signs out another place or this one", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  fireEvent.click(screen.getAllByRole("button", { name: /^Sign out the session/ })[0]!);
  await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
  press("Sign out");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Account" })).toBeNull());
  expect(sent).toEqual([
    { method: "GET", url: `${AUTH}/sessions`, authorization: "Bearer mine", body: undefined },
    { method: "DELETE", url: `${AUTH}/sessions/ase_01newer`, authorization: "Bearer mine", body: undefined },
    { method: "POST", url: `${AUTH}/sign-out`, authorization: "Bearer mine", body: {} },
  ]);
});

test("a password change says the user's other sessions ended, and lists where they are signed in again", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  fill("Current password", "correct horse battery");
  fill("New password", "another horse battery");
  answers.push(json(session("mine").user), json([SESSIONS[1]]));
  press("Change password");
  await screen.findByText("Your password is changed, and you are signed out everywhere else.");
  await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
  expect(sent.slice(1)).toEqual([
    { method: "POST", url: `${AUTH}/password`, authorization: "Bearer mine", body: { current_password: "correct horse battery", password: "another horse battery" } },
    { method: "GET", url: `${AUTH}/sessions`, authorization: "Bearer mine", body: undefined },
  ]);
  expect(screen.getByLabelText("Current password")).toHaveProperty("value", "");
});

test("turning on two-factor takes a code from the app, shows the recovery codes once, and then offers to turn it off", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  answers.push(json({ totp_secret: "JBSWY3DPEHPK3PXP", otpauth_uri: "otpauth://totp/Pinecrest:ada%40pinecrest.example?secret=JBSWY3DPEHPK3PXP" }));
  press("Turn on two-factor");
  await screen.findByText("JBSWY3DPEHPK3PXP");
  fill("Code", "135790");
  const twoFactor = within(screen.getByRole("region", { name: "Two-factor authentication" }));
  fireEvent.change(twoFactor.getByLabelText("Password"), { target: { value: "correct horse battery" } });
  answers.push(json({ recovery_codes: ["abcde-fghij", "klmno-pqrst"] }));
  press("Turn on");
  await screen.findByText("abcde-fghij");
  press("I saved them");
  await screen.findByRole("button", { name: "Turn off" });
  expect(screen.queryByText("abcde-fghij")).toBeNull();
  expect(sent.slice(1)).toEqual([
    { method: "POST", url: `${AUTH}/user/totp`, authorization: "Bearer mine", body: {} },
    { method: "POST", url: `${AUTH}/user/totp/confirm`, authorization: "Bearer mine", body: { code: "135790", current_password: "correct horse battery" } },
  ]);
});

test("a user who lost their app and recovery codes turns two-factor off without a code, as the 10 minutes after signing in allow", async () => {
  const on = session("mine");
  localStorage.setItem(KEY, JSON.stringify({ ...on, user: { ...on.user, two_factor: true } }));
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  answers.push(json({ totp_removed_at: "2026-11-29T20:00:00Z" }));
  press("Turn off");
  await screen.findByRole("button", { name: "Turn on two-factor" });
  expect(sent.slice(1)).toEqual([{ method: "POST", url: `${AUTH}/user/totp/remove`, authorization: "Bearer mine", body: {} }]);
});

test("the account card saves a new name, which the user button shows at once", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json(SESSIONS));
  page(
    <>
      <UserButton profileUrl="/account" />
      <UserProfile />
    </>,
  );
  await screen.findByText("This browser");
  fill("Name", "Ada Lovelace");
  answers.push(json({ ...session("mine").user, name: "Ada Lovelace" }));
  press("Save");
  await screen.findByText("Your name is saved.");
  fireEvent.click(screen.getByRole("button", { name: "Account: Ada Lovelace" }));
  expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe("/account");
  expect(sent.slice(1)).toEqual([{ method: "PATCH", url: `${AUTH}/user`, authorization: "Bearer mine", body: { name: "Ada Lovelace" } }]);
});

test("Delete account asks for the password in a dialog, and the deleted user is signed out", async () => {
  const restore = stubDialogs();
  try {
    localStorage.setItem(KEY, JSON.stringify(session("mine")));
    answers.push(json(SESSIONS));
    page(
      <>
        <UserProfile />
        <SignedOut>
          <p>signed out</p>
        </SignedOut>
      </>,
    );
    await screen.findByText("This browser");
    press("Delete account");
    const dialog = within(screen.getByRole("dialog", { name: "Delete your account?" }));
    expect(document.activeElement).toBe(dialog.getByLabelText("Password"));
    fireEvent.change(dialog.getByLabelText("Password"), { target: { value: "correct horse battery" } });
    answers.push(json({ deleted_user_id: session("mine").user.id, erased_at: "2026-11-29T10:00:00Z" }));
    fireEvent.click(dialog.getByRole("button", { name: "Delete account" }));
    await screen.findByText("signed out");
    expect(sent.slice(1)).toEqual([{ method: "POST", url: `${AUTH}/user/delete`, authorization: "Bearer mine", body: { current_password: "correct horse battery" } }]);
  } finally {
    restore();
  }
});

test("a user with no password emails themself a link back to the account page, which sets one", async () => {
  localStorage.setItem(KEY, JSON.stringify(passwordless("mine")));
  window.history.replaceState(null, "", "/account");
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  expect(screen.queryByLabelText("Current password")).toBeNull();
  answers.push(json({ email: "ada@pinecrest.example", purpose: "recovery", queued_at: "2026-11-29T10:00:00Z" }));
  press("Set a password");
  await screen.findByText("Check your email: its link brings you back here to set a password.");
  expect(sent[1]).toEqual({ method: "POST", url: `${AUTH}/email`, authorization: null, body: { email: "ada@pinecrest.example", purpose: "recovery", redirect_to: `${window.location.origin}/account` } });

  cleanup();
  sent = [];
  window.history.replaceState(null, "", "/account?token=one-time&type=recovery");
  answers.push(json(SESSIONS));
  page(<UserProfile />);
  await screen.findByText("This browser");
  expect(screen.queryByLabelText("Current password")).toBeNull();
  fill("New password", "another horse battery");
  answers.push(json(session("reset")), json([SESSIONS[1]]));
  press("Set password");
  await screen.findByText("Your password is changed, and you are signed out everywhere else.");
  expect(sent.slice(1, 2)).toEqual([{ method: "POST", url: `${AUTH}/password-reset`, authorization: null, body: { token: "one-time", password: "another horse battery" } }]);
  expect(screen.getByRole("button", { name: "Change password" })).toBeTruthy();
});

test("a user with no password deletes their account without typing one, and hears when to sign in again", async () => {
  const restore = stubDialogs();
  try {
    localStorage.setItem(KEY, JSON.stringify(passwordless("mine")));
    answers.push(json(SESSIONS));
    page(<UserProfile />);
    await screen.findByText("This browser");
    press("Delete account");
    const dialog = within(screen.getByRole("dialog", { name: "Delete your account?" }));
    expect(dialog.queryByLabelText("Password")).toBeNull();
    answers.push(json({ error: { type: "forbidden", message: "forbidden: sign in again: a user without a password deletes their account within 10 minutes of signing in" } }, 403));
    fireEvent.click(dialog.getByRole("button", { name: "Delete account" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Sign in again: a user without a password deletes their account within 10 minutes of signing in.");
    expect(sent.slice(1)).toEqual([{ method: "POST", url: `${AUTH}/user/delete`, authorization: "Bearer mine", body: { current_password: null } }]);
  } finally {
    restore();
  }
});

test("the checkout button asks the app's server for the price's page as the user, and goes there", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_pro" />);
  answers.push(json({ url: "/#stripe-checkout" }));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await waitFor(() => expect(window.location.hash).toBe("#stripe-checkout"));
  expect(sent).toEqual([{ method: "POST", url: "/api/checkout", authorization: "Bearer mine", body: { price_id: "price_pro" } }]);
});

test("the checkout button sends a signed-out visitor to sign in instead", async () => {
  page(<CheckoutButton priceId="price_pro" signInUrl="/#sign-in" />);
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await waitFor(() => expect(window.location.hash).toBe("#sign-in"));
  expect(sent).toEqual([]);
});

test("a checkout the app's server refuses says why and can be tried again", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_gone" />);
  answers.push(json({ error: { message: "That plan is no longer sold." } }, 400));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  expect((await screen.findByRole("alert")).textContent).toBe("That plan is no longer sold.");
  expect(screen.getByRole("button", { name: "Subscribe" })).toHaveProperty("disabled", false);
  expect(window.location.hash).toBe("");
});

test("an answer that is no web address is not followed", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_pro" />);
  answers.push(json({ url: "javascript:document.title='run'" }));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await screen.findByRole("alert");
  expect(document.title).not.toBe("run");
});

test("the billing portal button asks the app's server for the user's portal", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CustomerPortalButton />);
  answers.push(json({ url: "/#stripe-portal" }));
  fireEvent.click(await screen.findByRole("button", { name: "Manage billing" }));
  await waitFor(() => expect(window.location.hash).toBe("#stripe-portal"));
  expect(sent).toEqual([{ method: "POST", url: "/api/billing-portal", authorization: "Bearer mine", body: {} }]);
});

test("a plan gate shows its children to a user on the plan, and anyone else the way onto it", async () => {
  const gate = (
    <PlanGate plan={["pro", "team"]} priceId="price_pro" signInUrl="/sign-in">
      <p>reports</p>
    </PlanGate>
  );
  page(gate);
  await screen.findByRole("heading", { name: "Upgrade to Pro" });
  screen.getByRole("button", { name: "Upgrade to Pro" });
  expect(sent).toEqual([]);
  cleanup();

  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json({ plan: "team", status: "active" }));
  page(gate);
  await screen.findByText("reports");
  expect(sent).toEqual([{ method: "GET", url: "/api/subscription", authorization: "Bearer mine", body: undefined }]);
  cleanup();

  answers.push(json({ plan: "pro", status: "past_due" }));
  page(gate);
  await screen.findByRole("heading", { name: "Your last payment did not go through" });
  screen.getByRole("button", { name: "Manage billing" });
  expect(screen.queryByText("reports")).toBeNull();
  cleanup();

  answers.push(json({ plan: "starter", status: "active" }));
  page(gate);
  await screen.findByText("This is part of the Pro plan. Change your plan in billing.");
  screen.getByRole("button", { name: "Manage billing" });
});

test("the pricing table checks out the plan whose button is pressed, and links a plan with nothing to pay", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(
    <PricingTable
      endpoint="/api/pay"
      plans={[
        { name: "Free", price: "$0", features: ["1 project"], href: "/sign-up", action: "Start free" },
        { name: "Pro", price: "$12", period: "per month", features: ["Unlimited projects"], priceId: "price_pro", featured: true },
        { name: "Team", price: "$40", period: "per month", priceId: "price_team", action: "Choose Team" },
      ]}
    />,
  );
  expect((await screen.findByRole("link", { name: "Start free" })).getAttribute("href")).toBe("/sign-up");
  answers.push(json({ url: "/#stripe-team" }));
  press("Choose Team");
  await waitFor(() => expect(window.location.hash).toBe("#stripe-team"));
  expect(sent).toEqual([{ method: "POST", url: "/api/pay", authorization: "Bearer mine", body: { price_id: "price_team" } }]);
});

const SIGNED = "https://scaffold.llc/v1/storage/prj_1/uploads/ada.png?expires=1&signature=s";
const STORED = { project_id: PROJECT, name: "uploads/ada.png", size_bytes: 3, content_type: "image/png", stored_at: "2026-11-29T01:00:00Z" };
const choose = (container: HTMLElement, ...files: File[]) => fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });

test("a chosen file goes to the URL the app's server signs for the user, and the app gets the stored file", async () => {
  // Without it the upload goes through fetch, which this file answers. Its own test covers the browser's way.
  vi.stubGlobal("XMLHttpRequest", undefined);
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  const onUpload = vi.fn();
  const { container } = page(<FileUpload accept="image/*" onUpload={onUpload} />);
  const file = new File(["abc"], "ada.png", { type: "image/png" });
  answers.push(json({ url: SIGNED }), json(STORED));
  choose(container, file);
  expect((await screen.findByText("Uploaded, 3 B")).previousSibling?.textContent).toBe("ada.png");
  expect(sent).toEqual([
    { method: "POST", url: "/api/upload-url", authorization: "Bearer mine", body: { name: "ada.png", content_type: "image/png", size: 3 } },
    { method: "PUT", url: SIGNED, authorization: null, body: undefined },
  ]);
  expect(onUpload).toHaveBeenCalledWith(STORED, file);
});

test("a dropped file of another kind or over the size is refused in the page, and the rest are sent", async () => {
  vi.stubGlobal("XMLHttpRequest", undefined);
  const { container } = page(<FileUpload accept="image/*,.pdf" maxSize={4} multiple />);
  answers.push(json({ url: SIGNED }), json(STORED));
  const files = [new File(["abc"], "notes.txt", { type: "text/plain" }), new File(["abcde"], "big.png", { type: "image/png" }), new File(["abc"], "Plan.PDF")];
  fireEvent.drop(container.querySelector(".scaffold-drop")!, { dataTransfer: { files } });
  await screen.findByText("Uploaded, 3 B");
  expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual(["notes.txt is not a kind of file this takes.", "big.png is larger than 4 B."]);
  expect(sent.map(({ method, body }) => [method, body])).toEqual([
    ["POST", { name: "Plan.PDF", content_type: "", size: 3 }],
    ["PUT", undefined],
  ]);
});

test("an upload the app's server refuses says why on the file and can be tried again", async () => {
  vi.stubGlobal("XMLHttpRequest", undefined);
  const { container } = page(<FileUpload />);
  answers.push(json({ error: { message: "Sign in to upload a file." } }, 401));
  choose(container, new File(["abc"], "ada.png", { type: "image/png" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Sign in to upload a file.");
  answers.push(json({ url: SIGNED }), json(STORED));
  press("Try again");
  await screen.findByText("Uploaded, 3 B");
  expect(screen.queryByRole("alert")).toBeNull();
});

interface Note {
  id: number;
  text: string;
}
const notes = (channel?: string) => (
  <LiveList<Note> endpoint="/api/notes" channel={channel}>
    {(note) => note.text}
  </LiveList>
);
const NOTES_ASKED = { method: "GET", url: "/api/notes", authorization: "Bearer mine", body: undefined };
const following = () => sent.filter(({ url }) => url.includes("/realtime/channels/"));

test("a live list shows the rows the app's server answers the user, and loads them again when the channel gets a message", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json({ data: [{ id: 1, text: "Buy milk" }] }));
  page(notes("notes"));
  await screen.findByText("Buy milk");
  await waitFor(() => expect(following()).toEqual([{ method: "GET", url: `https://scaffold.llc/v1/projects/${PROJECT}/realtime/channels/notes`, authorization: "Bearer mine", body: undefined }]));
  answers.push(json([{ id: 1, text: "Buy milk" }, { id: 2, text: "Call Ada" }]));
  publish({ type: "message", channel: "notes", data: { changed: true } });
  await screen.findByText("Call Ada");
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Buy milk", "Call Ada"]);
  expect(sent.filter(({ url }) => url === "/api/notes")).toEqual([NOTES_ASKED, NOTES_ASKED]);
});

test("a list that could not be loaded says why in the server's words, and loads on Try again without a stream for a visitor", async () => {
  answers.push(json({ error: { message: "Sign in to see your notes." } }, 401));
  page(notes("notes"));
  expect((await screen.findByRole("alert")).textContent).toBe("Sign in to see your notes.");
  answers.push(json({ data: [] }));
  press("Try again");
  await screen.findByText("Nothing here yet.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(following()).toEqual([]);
});

test("the rows of a user who signed out are gone before the next answer comes", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  answers.push(json([{ id: 1, text: "Buy milk" }]));
  page(
    <>
      <Who />
      {notes()}
    </>,
  );
  await screen.findByText("Buy milk");
  let answerVisitor = (_answer: Response) => {};
  answers.push(json({}), new Promise<Response>((resolve) => (answerVisitor = resolve)) as unknown as Response);
  await act(() => auth.signOut());
  expect(screen.queryByText("Buy milk")).toBeNull();
  expect(screen.getByText("Loading...")).toBeTruthy();
  answerVisitor(json({ error: { message: "Sign in to see your notes." } }, 401));
  await screen.findByRole("alert");
  expect(screen.queryByText("Buy milk")).toBeNull();
});

test("a channel whose token renewal found no connection is followed once there is one", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  localStorage.setItem(KEY, JSON.stringify(session("old", 30)));
  const got: RealtimeEvent[] = [];
  function Follows() {
    useChannel("orders", (event) => got.push(event));
    return null;
  }
  // The renewal on opening the page fails, then the one the channel asks for.
  answers.push(new TypeError("fetch failed"), new TypeError("fetch failed"), json(session("new")));
  page(<Follows />);
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(following()).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  await vi.waitFor(() => expect(following().map(({ authorization }) => authorization)).toEqual(["Bearer new"]));
  const message: RealtimeEvent = { type: "message", channel: "orders", data: { id: 42 } };
  publish(message);
  await vi.waitFor(() => expect(got).toEqual([message]));
});

const FORMS = `https://scaffold.llc/v1/projects/${PROJECT}/forms`;
/** What a field's error and hint say, as a screen reader reads them with it. */
const describedBy = (field: HTMLElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

test("a waitlist sign-up goes to the project's form address with no token, and says the person is on the list", async () => {
  const onSent = vi.fn();
  page(<WaitlistForm askName onSent={onSent} />);
  let answer = (_answer: Response) => {};
  answers.push(new Promise<Response>((resolve) => (answer = resolve)) as unknown as Response);
  fill("Name", "Ada");
  fill("Email", " ada@pinecrest.example ");
  press("Join");
  expect((screen.getByRole("button", { name: "Sending..." }) as HTMLButtonElement).disabled).toBe(true);
  answer(json({ submission_id: "fsb_01jbz6e6g8j0k2m4n6p8r0s2t4" }));
  expect((await screen.findByRole("status")).textContent).toBe("Thanks, you are on the list.");
  expect(sent).toEqual([{ method: "POST", url: `${FORMS}/waitlist`, authorization: null, body: { fields: { name: "Ada", email: "ada@pinecrest.example" } } }]);
  expect(onSent).toHaveBeenCalledWith({ submission_id: "fsb_01jbz6e6g8j0k2m4n6p8r0s2t4" });
});

test("the contact form names what is wrong on the field, focused, and sends nothing until it is right", async () => {
  page(<ContactForm />);
  fill("Email", "ada.pinecrest.example");
  press("Send message");
  const email = screen.getByLabelText("Email");
  expect([email.getAttribute("aria-invalid"), describedBy(email), document.activeElement]).toEqual(["true", "Enter an email like you@example.com.", email]);
  expect(describedBy(screen.getByLabelText("Message"))).toBe("Write your message.");
  expect(sent).toEqual([]);
  fill("Email", "ada@pinecrest.example");
  fill("Message", "Do you ship to Lisbon?");
  press("Send message");
  expect((await screen.findByRole("status")).textContent).toBe("Thanks, your message is on its way.");
  expect(sent.map(({ url, body }) => [url, body])).toEqual([[`${FORMS}/contact`, { fields: { email: "ada@pinecrest.example", message: "Do you ship to Lisbon?" } }]]);
});

test("a submission Scaffold refuses says why in its words, keeps what was typed and sends again", async () => {
  page(<WaitlistForm />);
  answers.push(json({ error: { type: "rate_limited", message: "rate_limited: This form has taken every submission its plan allows this month" } }, 429));
  fill("Email", "ada@pinecrest.example");
  press("Join");
  expect((await screen.findByRole("alert")).textContent).toBe("This form has taken every submission its plan allows this month.");
  expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("ada@pinecrest.example");
  press("Join");
  await screen.findByRole("status");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(sent).toHaveLength(2);
});
