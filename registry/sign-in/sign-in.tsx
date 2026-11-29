"use client";

import { errorMessage, ScaffoldError, useAuth, type AppEmailPurpose, type AppSession } from "@scaffold-llc/sdk/react";
import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface SignInProps {
  /** Your sign-up page. Left out, the card turns into the sign-up form in place. */
  signUpUrl?: string;
  /** Where the links of the emails this form sends open, and where Google sends the browser back: a page that renders it, allowed by the project's auth settings. Left out, email links open the project's site URL and Google comes back to this page. */
  redirectTo?: string;
  /** Shows Continue with Google above the form, once the project's team has set up its Google client with `app_auth.google_set`. */
  google?: boolean;
  /** Called with the session once the user is signed in, to send them on. A Google sign-in finishes on the page Google comes back to, without it. */
  onSignIn?: (session: AppSession) => void;
  className?: string;
}

export interface SignUpProps extends Omit<SignInProps, "signUpUrl"> {
  /** Your sign-in page. Left out, the card turns into the sign-in form in place. */
  signInUrl?: string;
}

/** Signs a user in with their password or an emailed code, and resets a forgotten password. It renders nothing for a signed-in user. */
export function SignIn({ signUpUrl, ...rest }: SignInProps) {
  return <AuthCard {...rest} start="sign_in" otherUrl={signUpUrl} />;
}

/** Creates a user and confirms their address with the emailed code. It renders nothing for a signed-in user. */
export function SignUp({ signInUrl, ...rest }: SignUpProps) {
  return <AuthCard {...rest} start="sign_up" otherUrl={signInUrl} />;
}

/** `code` takes the code of a confirmation or sign-in email, `confirm` the confirmation code of a user whose right password came before it, `reset` a recovery email's code and the new password. */
type View = "sign_in" | "sign_up" | "magic" | "forgot" | "code" | "confirm" | "reset";

const PASSWORD_HINT = "At least 10 characters.";
const text = (form: FormData, name: string) => String(form.get(name) ?? "");
const unconfirmed = (error: unknown) => error instanceof ScaffoldError && (error.details as { reason?: string } | undefined)?.reason === "email_not_confirmed";

function AuthCard({ start, otherUrl, redirectTo, google = false, onSignIn, className }: Omit<SignInProps, "signUpUrl"> & { start: "sign_in" | "sign_up"; otherUrl?: string }) {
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
  // Null means the user's two-factor code comes first, in the card `auth.challenge` opens.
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
  const codeField = <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />;
  // Why the email link that opened the page signed nobody in stays up until the person does something else.
  const wrong = failure ?? (linkLeft ? null : auth.linkError);
  const notices = (
    <>
      {wrong !== null && (
        <p role="alert" className="text-destructive text-sm">
          {errorMessage(wrong)}
        </p>
      )}
      {resent && (
        <p role="status" className="text-muted-foreground text-sm">
          We sent a new email.
        </p>
      )}
    </>
  );
  const link = (label: string, onClick: () => void) => (
    <Button type="button" variant="link" className="h-auto p-0" disabled={busy} onClick={onClick}>
      {label}
    </Button>
  );
  const back = link(start === "sign_in" ? "Back to sign in" : "Back to sign up", () => go(start));
  const other = (label: string, to: View) =>
    otherUrl === undefined ? (
      link(label, () => go(to))
    ) : (
      <a href={otherUrl} className="font-medium underline-offset-4 hover:underline">
        {label}
      </a>
    );
  const card = (title: string, description: ReactNode, form: ReactNode, footer: ReactNode) => (
    <Card key={view} className={cn("w-full max-w-sm", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description !== null && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{form}</CardContent>
      <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-sm">{footer}</CardFooter>
    </Card>
  );
  const withGoogle = (form: ReactNode) =>
    google ? (
      <div className="grid gap-4">
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void attempt(() => auth.signInWithGoogle({ redirectTo }))}>
          <GoogleMark />
          Continue with Google
        </Button>
        <p className="text-muted-foreground before:bg-border after:bg-border flex items-center gap-3 text-xs before:h-px before:flex-1 after:h-px after:flex-1">or</p>
        {form}
      </div>
    ) : (
      form
    );
  const submitButton = (label: string) => (
    <Button type="submit" className="w-full" disabled={busy}>
      {label}
    </Button>
  );

  if (view === "second_factor") {
    const cancel = () => {
      auth.signInCancel();
      go("sign_in");
    };
    return card(
      "Enter your code",
      "Enter the 6-digit code from your authenticator app, or one of your recovery codes.",
      <form className="grid gap-4" onSubmit={submit(async (form) => signedIn(await auth.signInVerify({ code: text(form, "code").trim() })))}>
        <Field label="Code" name="code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={11} required />
        {notices}
        {submitButton("Continue")}
      </form>,
      link("Back to sign in", cancel),
    );
  }

  if (view === "sign_in") {
    return card(
      "Sign in",
      null,
      withGoogle(
        <form className="grid gap-4" onSubmit={submit(signIn)}>
          {emailField}
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          {notices}
          {submitButton("Sign in")}
        </form>,
      ),
      <>
        {link("Email me a code instead", () => go("magic"))}
        {link("Forgot password?", () => go("forgot"))}
        <p className="text-muted-foreground w-full">No account yet? {other("Sign up", "sign_up")}</p>
      </>,
    );
  }

  if (view === "sign_up") {
    const signUp = async (form: FormData) => {
      await auth.signUp({ email, password: text(form, "password"), name: text(form, "name").trim() || null });
      askCode("confirmation");
    };
    return card(
      "Create your account",
      null,
      withGoogle(
        <form className="grid gap-4" onSubmit={submit(signUp)}>
          <Field label="Name" name="name" autoComplete="name" maxLength={100} hint="Optional." />
          {emailField}
          <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint={PASSWORD_HINT} />
          {notices}
          {submitButton("Sign up")}
        </form>,
      ),
      <p className="text-muted-foreground">Already have an account? {other("Sign in", "sign_in")}</p>,
    );
  }

  if (view === "magic" || view === "forgot") {
    const magic = view === "magic";
    const ask = async () => {
      await send(magic ? "magic_link" : "recovery");
      if (magic) askCode("magic_link");
      else go("reset");
    };
    return card(
      magic ? "Sign in with a code" : "Reset your password",
      magic ? "We will email you a 6-digit code and a link. Either one signs you in." : "We will email you a 6-digit code and a link. Either one lets you set a new password.",
      <form className="grid gap-4" onSubmit={submit(ask)}>
        {emailField}
        {notices}
        {submitButton(magic ? "Email me a code" : "Email me a reset code")}
      </form>,
      back,
    );
  }

  if (view === "code" || view === "confirm") {
    return card(
      view === "confirm" ? "Confirm your email" : "Check your email",
      view === "confirm" ? (
        <>
          Your email is not confirmed yet. Enter the 6-digit code we sent to <strong>{email}</strong> when you signed up, or open the link in that email.
        </>
      ) : (
        <>
          We sent a 6-digit code to <strong>{email}</strong>. Enter it here, or open the link in the email.
        </>
      ),
      <form className="grid gap-4" onSubmit={submit(async (form) => signedIn(await auth.verify({ purpose: codeFor, email, code: text(form, "code") })))}>
        {codeField}
        {notices}
        {submitButton("Continue")}
      </form>,
      <>
        {link("Send a new code", () => void resend(codeFor))}
        {back}
      </>,
    );
  }

  const reset = async (form: FormData) => {
    const password = text(form, "password");
    signedIn(await auth.passwordReset(linkToken !== null ? { token: linkToken, password } : { email, code: text(form, "code"), password }));
  };
  return card(
    "Set a new password",
    linkToken === null ? (
      <>
        If <strong>{email}</strong> has an account, we sent it a 6-digit code. Enter it here, or open the link in the email.
      </>
    ) : null,
    <form className="grid gap-4" onSubmit={submit(reset)}>
      {linkToken === null && codeField}
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint={PASSWORD_HINT} />
      {notices}
      {submitButton("Set password and sign in")}
    </form>,
    <>
      {linkToken === null ? link("Send a new code", () => void resend("recovery")) : link("Send a new email", () => go("forgot"))}
      {back}
    </>,
  );
}

function Field({ label, hint, ...input }: ComponentProps<typeof Input> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      )}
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
