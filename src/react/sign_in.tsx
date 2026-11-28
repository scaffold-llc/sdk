import { useState, type FormEvent } from "react";
import type { AppEmailPurpose, AppSession } from "../generated/types.js";
import { Button, Field, Notice, readable, TextLink } from "./parts.js";
import { useAuth, useRoot } from "./provider.js";

export interface SignInProps {
  /** Your sign-up page. Left out, the form turns into the sign-up form in place. */
  signUpUrl?: string;
  /** Where the links of the emails this form sends open: a page that renders it, allowed by the project's auth settings. Left out, they open the project's site URL. */
  redirectTo?: string;
  /** Called with the session once this form signs the user in, to send them on. */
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

/** `code` takes the code of a confirmation or magic link email, `reset` a recovery email's code and the new password. */
type View = "sign_in" | "sign_up" | "magic" | "forgot" | "code" | "reset";

interface AuthFormProps extends Omit<SignInProps, "signUpUrl"> {
  component: string;
  start: "sign_in" | "sign_up";
  /** The page of the other of the two forms. */
  otherUrl: string | undefined;
}

const PASSWORD_HINT = "At least 10 characters.";
const text = (form: FormData, name: string) => String(form.get(name) ?? "");

function AuthForm({ component, start, otherUrl, redirectTo, onSignIn, className }: AuthFormProps) {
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
  const view = linkToken !== null ? "reset" : chosen;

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
  const signedIn = (session: AppSession) => onSignIn?.(session);
  const send = async (purpose: AppEmailPurpose) => void (await auth.emailSend({ email, purpose, redirect_to: redirectTo }));
  const resend = (purpose: AppEmailPurpose) =>
    attempt(async () => {
      await send(purpose);
      setResent(true);
    });
  const askCode = (purpose: "confirmation" | "magic_link") => {
    setCodeFor(purpose);
    go("code");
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
  const back = (
    <TextLink disabled={busy} onClick={() => go(start)}>
      {start === "sign_in" ? "Back to sign in" : "Back to sign up"}
    </TextLink>
  );
  const other = (label: string, to: View) => (otherUrl === undefined ? <TextLink onClick={() => go(to)}>{label}</TextLink> : <TextLink href={otherUrl}>{label}</TextLink>);

  if (view === "sign_in") {
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">Sign in</h2>
        <form className="scaffold-form" onSubmit={submit(async (form) => signedIn(await auth.signIn({ email, password: text(form, "password") })))}>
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

  if (view === "code") {
    return (
      <div {...root} key={view}>
        <h2 className="scaffold-title">Check your email</h2>
        <p className="scaffold-text">
          We sent a 6-digit code to <strong>{email}</strong>. Enter it here, or open the link in the email.
        </p>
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
