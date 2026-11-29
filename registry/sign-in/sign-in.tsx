"use client";

import { errorMessage, useAuth, type AppEmailPurpose, type AppSession } from "@scaffold-llc/sdk/react";
import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface SignInProps {
  /** Your sign-up page. Left out, the card turns into the sign-up form in place. */
  signUpUrl?: string;
  /** Where the links of the emails this form sends open: a page that renders it, allowed by the project's auth settings. Left out, they open the project's site URL. */
  redirectTo?: string;
  /** Called with the session once the user is signed in, to send them on. */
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

/** `code` takes the code of a confirmation or sign-in email, `reset` a recovery email's code and the new password. */
type View = "sign_in" | "sign_up" | "magic" | "forgot" | "code" | "reset";

const PASSWORD_HINT = "At least 10 characters.";
const text = (form: FormData, name: string) => String(form.get(name) ?? "");

function AuthCard({ start, otherUrl, redirectTo, onSignIn, className }: Omit<SignInProps, "signUpUrl"> & { start: "sign_in" | "sign_up"; otherUrl?: string }) {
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
  const submitButton = (label: string) => (
    <Button type="submit" className="w-full" disabled={busy}>
      {label}
    </Button>
  );

  if (view === "sign_in") {
    return card(
      "Sign in",
      null,
      <form className="grid gap-4" onSubmit={submit(async (form) => signedIn(await auth.signIn({ email, password: text(form, "password") })))}>
        {emailField}
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {notices}
        {submitButton("Sign in")}
      </form>,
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
      <form className="grid gap-4" onSubmit={submit(signUp)}>
        <Field label="Name" name="name" autoComplete="name" maxLength={100} hint="Optional." />
        {emailField}
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint={PASSWORD_HINT} />
        {notices}
        {submitButton("Sign up")}
      </form>,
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

  if (view === "code") {
    return card(
      "Check your email",
      <>
        We sent a 6-digit code to <strong>{email}</strong>. Enter it here, or open the link in the email.
      </>,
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
