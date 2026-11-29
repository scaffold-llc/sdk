import { useCallback, useEffect, useId, useState, type FormEvent, type MouseEvent } from "react";
import type { AppSessionInfo, TotpSetup } from "../generated/types.js";
import { ConfirmDialog } from "./confirm_dialog.js";
import { Button, Field, Notice, readable, TextLink } from "./parts.js";
import { useAuth, useRoot } from "./provider.js";

export interface UserProfileProps {
  /** Where the email that sets a password links back to: a page that renders this, allowed by the project's auth settings. Left out, it is this page. */
  redirectTo?: string;
  className?: string;
}

/** The signed-in user's account: their name, their password, two-factor, every place they are signed in, each of which they can sign out, and deleting the account. It renders nothing for anyone else. */
export function UserProfile({ redirectTo, className }: UserProfileProps) {
  const root = useRoot("UserProfile", "scaffold-card", className);
  const { user } = useAuth();
  // A new password ends the user's other sessions, so the list loads again after one.
  const [changes, setChanges] = useState(0);
  if (!user) return null;
  // A session kept from before Scaffold said whether the user has a password reads as having one.
  const hasPassword = user.has_password !== false;
  return (
    <div {...root} data-wide="">
      <h2 className="scaffold-title">Account</h2>
      <dl className="scaffold-facts">
        <dt>Email</dt>
        <dd>{user.email}</dd>
      </dl>
      <NameChange name={user.name ?? ""} />
      <PasswordChange hasPassword={hasPassword} redirectTo={redirectTo} onChanged={() => setChanges((count) => count + 1)} />
      <TwoFactor on={user.two_factor} hasPassword={hasPassword} />
      <Sessions key={changes} />
      <DeleteAccount hasPassword={hasPassword} />
    </div>
  );
}

/** One form's submit: whether it waits, why it failed, and whether it went through. */
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(null);
    setDone(false);
    try {
      await task();
      setDone(true);
    } catch (caught) {
      setFailure(caught);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failure, done, run };
}

function NameChange({ name }: { name: string }) {
  const { accountUpdate } = useAuth();
  const heading = useId();
  const { busy, failure, done, run } = useAttempt();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get("name")).trim();
    void run(() => accountUpdate({ name: typed }));
  };

  return (
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Profile
      </h3>
      <form className="scaffold-form" onSubmit={submit}>
        <Field label="Name" name="name" autoComplete="name" maxLength={100} defaultValue={name} />
        {failure !== null && <Notice tone="danger">{readable(failure)}</Notice>}
        {done && <Notice tone="success">Your name is saved.</Notice>}
        <Button type="submit" variant="secondary" block disabled={busy}>
          Save
        </Button>
      </form>
    </section>
  );
}

function PasswordChange({ hasPassword, redirectTo, onChanged }: { hasPassword: boolean; redirectTo?: string; onChanged: () => void }) {
  const { user, recoveryToken, passwordChange, passwordReset, emailSend } = useAuth();
  const heading = useId();
  const change = useAttempt();
  const email = useAttempt();

  // The email below sets a password: its link opens this page with a token, which the new password goes with.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password"));
    void change.run(async () => {
      if (recoveryToken !== null) await passwordReset({ token: recoveryToken, password });
      else await passwordChange({ current_password: String(fields.get("current_password")), password });
      form.reset();
      onChanged();
    });
  };
  const sendLink = () => email.run(() => emailSend({ email: user!.email, purpose: "recovery", redirect_to: redirectTo ?? window.location.origin + window.location.pathname }));
  const withoutOne = recoveryToken === null && !hasPassword;

  return (
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Password
      </h3>
      {withoutOne ? (
        <>
          <p className="scaffold-text">You sign in with an emailed link or Google, so you have no password yet.</p>
          <Button variant="secondary" block disabled={email.busy} onClick={() => void sendLink()}>
            Set a password
          </Button>
        </>
      ) : (
        <form className="scaffold-form" onSubmit={submit}>
          {recoveryToken === null && <Field label="Current password" name="current_password" type="password" autoComplete="current-password" required />}
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
          {change.failure !== null && <Notice tone="danger">{readable(change.failure)}</Notice>}
          {change.done && <Notice tone="success">Your password is changed, and you are signed out everywhere else.</Notice>}
          <Button type="submit" variant="secondary" block disabled={change.busy}>
            {recoveryToken === null ? "Change password" : "Set password"}
          </Button>
        </form>
      )}
      {recoveryToken === null && hasPassword && (
        <p className="scaffold-text">
          Forgot it?{" "}
          <TextLink disabled={email.busy} onClick={() => void sendLink()}>
            Email me a link to set a new one
          </TextLink>
        </p>
      )}
      {email.failure !== null && <Notice tone="danger">{readable(email.failure)}</Notice>}
      {email.done && recoveryToken === null && <Notice tone="success">Check your email: its link brings you back here to set a password.</Notice>}
    </section>
  );
}

/** Scaffold's condition for deleting an account without a password, so a stolen token alone cannot. */
const WITHOUT_PASSWORD = "Without a password, this works only in the 10 minutes after you sign in.";

function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const { accountDelete } = useAuth();
  const heading = useId();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const answer = (open: boolean) => {
    setAsking(open);
    if (!open) setPassword("");
  };

  return (
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Delete account
      </h3>
      <p className="scaffold-text">Erases your account and signs you out everywhere. It cannot be undone.</p>
      <Button variant="danger" block onClick={() => setAsking(true)}>
        Delete account
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={answer}
        title="Delete your account?"
        description={hasPassword ? "Your email, password and sign-ins are erased for good." : `Your email and sign-ins are erased for good. ${WITHOUT_PASSWORD}`}
        confirmLabel="Delete account"
        danger
        onConfirm={() => accountDelete({ current_password: password || null })}
      >
        {hasPassword && <Field label="Password" name="current_password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}
      </ConfirmDialog>
    </section>
  );
}

/** Turns on two-factor with an authenticator app, shows the recovery codes once, and turns it off or replaces the codes with a fresh code. */
function TwoFactor({ on, hasPassword }: { on: boolean; hasPassword: boolean }) {
  const { totpSetup, totpConfirm, totpRemove, recoveryCodesRegenerate } = useAuth();
  const heading = useId();
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const { busy, failure, run } = useAttempt();

  const submit = (task: (code: string, form: FormData) => Promise<void>) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => task(String(form.get("code")).trim(), form));
  };
  const confirm = submit(async (code, form) => {
    setCodes((await totpConfirm({ code, current_password: hasPassword ? String(form.get("current_password")) : null })).recovery_codes);
    setSetup(null);
  });
  const regenerate = submit(async (code) => setCodes((await recoveryCodesRegenerate({ code })).recovery_codes));
  // Not a submit, so it skips the code's required check: in the 10 minutes after signing in it needs none.
  const turnOff = (event: MouseEvent<HTMLButtonElement>) => {
    const code = String(new FormData(event.currentTarget.form ?? undefined).get("code") ?? "").trim();
    void run(() => totpRemove(code ? { code } : {}));
  };
  const problem = failure !== null && <Notice tone="danger">{readable(failure)}</Notice>;

  let body;
  if (codes !== null) {
    body = (
      <>
        <p className="scaffold-text">Save these recovery codes somewhere safe. Each signs you in once if you lose your authenticator app, and they are shown only now.</p>
        <ul className="scaffold-list">
          {codes.map((code) => (
            <li key={code} className="scaffold-list-row" data-code="">
              {code}
            </li>
          ))}
        </ul>
        <Button variant="secondary" block onClick={() => setCodes(null)}>
          I saved them
        </Button>
      </>
    );
  } else if (on) {
    body = (
      <form className="scaffold-form" onSubmit={regenerate}>
        <p className="scaffold-text">Sign-in asks for a code from your authenticator app.</p>
        <Field label="Code from your app, or a recovery code" name="code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={11} required hint="Lost both? Turn it off without a code in the 10 minutes after signing in." />
        {problem}
        <div className="scaffold-row">
          <Button type="submit" variant="secondary" disabled={busy}>
            New recovery codes
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={turnOff}>
            Turn off
          </Button>
        </div>
      </form>
    );
  } else if (setup !== null) {
    body = (
      <form className="scaffold-form" onSubmit={confirm}>
        <p className="scaffold-text">
          Add this key to your authenticator app, or <TextLink href={setup.otpauth_uri}>open it in the app</TextLink> on a device that has one. Then enter the code it shows.
        </p>
        <p className="scaffold-text" data-code="">
          {setup.totp_secret}
        </p>
        <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required data-code="" />
        {hasPassword && <Field label="Password" name="current_password" type="password" autoComplete="current-password" required />}
        {problem}
        <Button type="submit" block disabled={busy}>
          Turn on
        </Button>
        <TextLink disabled={busy} onClick={() => setSetup(null)}>
          Cancel
        </TextLink>
      </form>
    );
  } else {
    body = (
      <>
        <p className="scaffold-text">Ask for a code from an authenticator app each time you sign in.</p>
        {problem}
        <Button variant="secondary" block disabled={busy} onClick={() => void run(async () => setSetup(await totpSetup()))}>
          Turn on two-factor
        </Button>
      </>
    );
  }

  return (
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Two-factor authentication
      </h3>
      {body}
    </section>
  );
}

const SIGNED_IN_AT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
/** This browser's session first, then the newest. */
const ordered = (sessions: AppSessionInfo[]) => [...sessions].sort((a, b) => Number(b.current) - Number(a.current) || b.started_at.localeCompare(a.started_at));

function Sessions() {
  const { sessionList, sessionRevoke } = useAuth();
  const heading = useId();
  const [sessions, setSessions] = useState<AppSessionInfo[]>();
  const [failure, setFailure] = useState<unknown>(null);
  const [ending, setEnding] = useState(false);

  const load = useCallback(() => sessionList().then((all) => setSessions(ordered(all)), setFailure), [sessionList]);
  useEffect(() => void load(), [load]);
  const retry = () => {
    setFailure(null);
    void load();
  };

  const end = async (session: AppSessionInfo) => {
    setEnding(true);
    setFailure(null);
    try {
      await sessionRevoke(session.id);
      setSessions((all) => all?.filter((one) => one.id !== session.id));
    } catch (caught) {
      setFailure(caught);
    } finally {
      setEnding(false);
    }
  };

  return (
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Where you are signed in
      </h3>
      {failure !== null && <Notice tone="danger">{readable(failure)}</Notice>}
      {sessions === undefined && (failure === null ? <p className="scaffold-text">Loading...</p> : <TextLink onClick={retry}>Try again</TextLink>)}
      {sessions !== undefined && (
        <ul className="scaffold-list">
          {sessions.map((session) => {
            const at = SIGNED_IN_AT.format(new Date(session.started_at));
            return (
              <li key={session.id} className="scaffold-list-row scaffold-session">
                <span>
                  <span className="scaffold-session-where">{session.current ? "This browser" : "Another browser or device"}</span>
                  <span className="scaffold-session-at">Signed in {at}</span>
                </span>
                <TextLink disabled={ending} aria-label={session.current ? "Sign out" : `Sign out the session signed in ${at}`} onClick={() => void end(session)}>
                  Sign out
                </TextLink>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
