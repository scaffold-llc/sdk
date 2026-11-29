import { useState, type FormEvent } from "react";
import { ScaffoldError } from "../client.js";
import type { AppEmailPurpose, AppSession } from "../generated/types.js";
import { Button, Field, Notice, readable, TextLink } from "./parts.js";
import { useAuth, useRoot } from "./provider.js";

export interface SignInProps {
  /** Your sign-up page. Left out, the form turns into the sign-up form in place. */
  signUpUrl?: string;
  /** Where the links of the emails this form sends open, and where Google sends the browser back: a page that renders it, allowed by the project's auth settings. Left out, email links open the project's site URL and Google comes back to this page. */
  redirectTo?: string;
  /** Shows Continue with Google above the form, once the project's team has set up its Google client with `app_auth.google_set`. */
  google?: boolean;
  /** Called with the session once this form signs the user in, to send them on. A Google sign-in finishes on the page Google comes back to, without it. */
  onSignIn?: (session: AppSession) => void;
  className?: string;
}

export interface SignUpProps extends Omit<SignInProps, "signUpUrl"> {
  /** Your sign-in page. Left out, the form turns into the sign-in form in place. */
  signInUrl?: string;
}

/** Signs a user in with their password or an emailed code, and resets a forgotten password. It renders nothing for a signed-in user. */
export function SignIn({ signUpUrl, ...rest }: SignInProps) {
  return <AuthForm {...rest} component="SignIn" start="sign_in" otherUrl={signUpUrl} />;
}

/** Creates a user and confirms their address with the emailed code. It renders nothing for a signed-in user. */
export function SignUp({ signInUrl, ...rest }: SignUpProps) {
  return <AuthForm {...rest} component="SignUp" start="sign_up" otherUrl={signInUrl} />;
}

/** `code` takes the code of a confirmation or magic link email, `confirm` the confirmation code of a user whose right password came before it, `reset` a recovery email's code and the new password. */
type View = "sign_in" | "sign_up" | "magic" | "forgot" | "code" | "confirm" | "reset";

interface AuthFormProps extends Omit<SignInProps, "signUpUrl"> {
  component: string;
  start: "sign_in" | "sign_up";
  /** The page of the other of the two forms. */
  otherUrl: string | undefined;
}

const PASSWORD_HINT = "At least 10 characters.";
const text = (form: FormData, name: string) => String(form.get(name) ?? "");
const unconfirmed = (error: unknown) => error instanceof ScaffoldError && (error.details as { reason?: string } | undefined)?.reason === "email_not_confirmed";

function AuthForm({ component, start, otherUrl, redirectTo, google = false, onSignIn, className }: AuthFormProps) {
  const root = useRoot(component, "scaffold-card", className);
  const auth = useAuth();
  const [chosen, setView] = useState<View>(start);
  const [email, setEmail] = useState("");
  const [codeFor, setCodeFor] = useState<"confirmation" | "magic_link">("confirmation");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [resent, setResent] = useState(false);
  // A reset link that opened this page asks for the new password at once, until the person turns away from it.
  const [linkLeft, setLinkLeft] = useState(false);
  const linkToken = linkLeft ? null : auth.recoveryToken;
  // Each view is keyed by its name below, so no input of one keeps what was typed into another's.
  const view = auth.challenge !== null ? "second_factor" : linkToken !== null ? "reset" : chosen;

  if (!auth.isLoaded || auth.isSignedIn) return null;

  const go = (next: View) => {
    setLinkLeft(true);
    setView(next);
    setFailure(null);
    setResent(false);
  };
  const attempt = async (task: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    setResent(false);
    try {
      await task();
    } catch (caught) {
      setFailure(caught);
    } finally {
      setBusy(false);
    }
  };
  const submit = (task: (form: FormData) => Promise<void>) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void attempt(() => task(form));
  };
  // A call of its own, since `onSignIn?.(await ...)` would skip the sign-in itself when no one listens.
  // Null means the user's two-factor code comes first, in the view `auth.challenge` opens.
  const signedIn = (session: AppSession | null) => {
    if (session) onSignIn?.(session);
  };
  const send = async (purpose: AppEmailPurpose) => void (await auth.emailSend({ email, purpose, redirect_to: redirectTo }));
  const resend = (purpose: AppEmailPurpose) =>
    attempt(async () => {
      await send(purpose);
      setResent(true);
    });
  const askCode = (purpose: "confirmation" | "magic_link", next: "code" | "confirm" = "code") => {
    setCodeFor(purpose);
    go(next);
  };
  const signIn = async (form: FormData) => {
    try {
      signedIn(await auth.signIn({ email, password: text(form, "password") }));
    } catch (caught) {
      if (!unconfirmed(caught)) throw caught;
      askCode("confirmation", "confirm");
    }
  };

  const emailField = <Field label="Email" name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />;
  const codeField = <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required data-code="" />;
  // Why the email link that opened the page signed nobody in stays up until the person does something else.
  const wrong = failure ?? (linkLeft ? null : auth.linkError);
  const notices = (
    <>
      {wrong !== null && <Notice tone="danger">{readable(wrong)}</Notice>}
      {resent && <Notice tone="success">We sent a new email.</Notice>}
    </>
  );
  const withGoogle = google && (
    <>
      <Button variant="secondary" block disabled={busy} onClick={() => void attempt(() => auth.signInWithGoogle({ redirectTo }))}>
        <GoogleMark />
        Continue with Google
      </Button>
      <p className="scaffold-or">or</p>
    </>
  );
  const back = (
    <TextLink disabled={busy} onClick={() => go(start)}>
      {start === "sign_in" ? "Back to sign in" : "Back to sign up"}
    </TextLink>
  );
  const other = (label: string, to: View) => (otherUrl === undefined ? <TextLink onClick={() => go(to)}>{label}</TextLink> : <TextLink href={otherUrl}>{label}</TextLink>);

  if (view === "second_factor") {
    const cancel = () => {
      auth.signInCancel();
      go("sign_in");
    };
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">Enter your code</h2>
        <p className="scaffold-text">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
        <form className="scaffold-form" onSubmit={submit(async (form) => signedIn(await auth.signInVerify({ code: text(form, "code").trim() })))}>
          <Field label="Code" name="code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={11} required data-code="" />
          {notices}
          <Button type="submit" block disabled={busy}>
            Continue
          </Button>
        </form>
        <div className="scaffold-row">
          <TextLink disabled={busy} onClick={cancel}>
            Back to sign in
          </TextLink>
        </div>
      </div>
    );
  }

  if (view === "sign_in") {
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">Sign in</h2>
        {withGoogle}
        <form className="scaffold-form" onSubmit={submit(signIn)}>
          {emailField}
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          {notices}
          <Button type="submit" block disabled={busy}>
            Sign in
          </Button>
        </form>
        <div className="scaffold-row">
          <TextLink disabled={busy} onClick={() => go("magic")}>
            Email me a code instead
          </TextLink>
          <TextLink disabled={busy} onClick={() => go("forgot")}>
            Forgot password?
          </TextLink>
        </div>
        <p className="scaffold-text">No account yet? {other("Sign up", "sign_up")}</p>
      </div>
    );
  }

  if (view === "sign_up") {
    const signUp = async (form: FormData) => {
      await auth.signUp({ email, password: text(form, "password"), name: text(form, "name").trim() || null });
      askCode("confirmation");
    };
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">Create your account</h2>
        {withGoogle}
        <form className="scaffold-form" onSubmit={submit(signUp)}>
          <Field label="Name" name="name" autoComplete="name" maxLength={100} hint="Optional." />
          {emailField}
          <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint={PASSWORD_HINT} />
          {notices}
          <Button type="submit" block disabled={busy}>
            Sign up
          </Button>
        </form>
        <p className="scaffold-text">Already have an account? {other("Sign in", "sign_in")}</p>
      </div>
    );
  }

  if (view === "magic" || view === "forgot") {
    const magic = view === "magic";
    const ask = async () => {
      await send(magic ? "magic_link" : "recovery");
      if (magic) askCode("magic_link");
      else go("reset");
    };
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">{magic ? "Sign in with a code" : "Reset your password"}</h2>
        <p className="scaffold-text">{magic ? "We will email you a 6-digit code and a link. Either one signs you in." : "We will email you a 6-digit code and a link. Either one lets you set a new password."}</p>
        <form className="scaffold-form" onSubmit={submit(ask)}>
          {emailField}
          {notices}
          <Button type="submit" block disabled={busy}>
            {magic ? "Email me a code" : "Email me a reset code"}
          </Button>
        </form>
        <div className="scaffold-row">{back}</div>
      </div>
    );
  }

  if (view === "code" || view === "confirm") {
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">{view === "confirm" ? "Confirm your email" : "Check your email"}</h2>
        {view === "confirm" ? (
          <p className="scaffold-text">
            Your email is not confirmed yet. Enter the 6-digit code we sent to <strong>{email}</strong> when you signed up, or open the link in that email.
          </p>
        ) : (
          <p className="scaffold-text">
            We sent a 6-digit code to <strong>{email}</strong>. Enter it here, or open the link in the email.
          </p>
        )}
        <form className="scaffold-form" onSubmit={submit(async (form) => signedIn(await auth.verify({ purpose: codeFor, email, code: text(form, "code") })))}>
          {codeField}
          {notices}
          <Button type="submit" block disabled={busy}>
            Continue
          </Button>
        </form>
        <div className="scaffold-row">
          <TextLink disabled={busy} onClick={() => void resend(codeFor)}>
            Send a new code
          </TextLink>
          {back}
        </div>
      </div>
    );
  }

  const reset = async (form: FormData) => {
    const password = text(form, "password");
    signedIn(await auth.passwordReset(linkToken !== null ? { token: linkToken, password } : { email, code: text(form, "code"), password }));
  };
  return (
    <div {...root} key={view}>
      <h2 className="scaffold-title">Set a new password</h2>
      {linkToken === null && (
        <p className="scaffold-text">
          If <strong>{email}</strong> has an account, we sent it a 6-digit code. Enter it here, or open the link in the email.
        </p>
      )}
      <form className="scaffold-form" onSubmit={submit(reset)}>
        {linkToken === null && codeField}
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint={PASSWORD_HINT} />
        {notices}
        <Button type="submit" block disabled={busy}>
          Set password and sign in
        </Button>
      </form>
      <div className="scaffold-row">
        {linkToken === null ? (
          <TextLink disabled={busy} onClick={() => void resend("recovery")}>
            Send a new code
          </TextLink>
        ) : (
          <TextLink disabled={busy} onClick={() => go("forgot")}>
            Send a new email
          </TextLink>
        )}
        {back}
      </div>
    </div>
  );
}

/** Google's G, which its sign-in branding asks for beside "Continue with Google". */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
