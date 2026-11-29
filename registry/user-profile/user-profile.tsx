"use client";

import { errorMessage, useAuth, type AppSessionInfo } from "@scaffold-llc/sdk/react";
import { useCallback, useEffect, useId, useState, type ComponentProps, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface UserProfileProps {
  /** Where the email that sets a password links back to: a page that renders this, allowed by the project's auth settings. Left out, it is this page. */
  redirectTo?: string;
  className?: string;
}

/** The signed-in user's account: their name, their password, every place they are signed in, each of which they can sign out, and deleting the account. It renders nothing for anyone else. */
export function UserProfile({ redirectTo, className }: UserProfileProps) {
  const { user } = useAuth();
  // A new password ends the user's other sessions, so the list loads again after one.
  const [changes, setChanges] = useState(0);
  if (!user) return null;
  // A session kept from before Scaffold said whether the user has a password reads as having one.
  const hasPassword = user.has_password !== false;
  return (
    <Card className={cn("w-full max-w-lg", className)}>
      <CardHeader>
        <CardTitle className="text-xl">Account</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6">
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="break-words">{user.email}</dd>
        </dl>
        <NameChange name={user.name ?? ""} />
        <PasswordChange hasPassword={hasPassword} redirectTo={redirectTo} onChanged={() => setChanges((count) => count + 1)} />
        <Sessions key={changes} />
        <DeleteAccount hasPassword={hasPassword} />
      </CardContent>
    </Card>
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
    <section className="grid gap-4 border-t pt-6" aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-semibold">
        Profile
      </h3>
      <form className="grid gap-4" onSubmit={submit}>
        <Field label="Name" name="name" autoComplete="name" maxLength={100} defaultValue={name} />
        <Failure failure={failure} />
        {done && (
          <p role="status" className="text-sm">
            Your name is saved.
          </p>
        )}
        <Button type="submit" variant="outline" disabled={busy}>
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
    <section className="grid gap-4 border-t pt-6" aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-semibold">
        Password
      </h3>
      {withoutOne ? (
        <>
          <p className="text-muted-foreground text-sm">You sign in with an emailed link or Google, so you have no password yet.</p>
          <Button variant="outline" disabled={email.busy} onClick={() => void sendLink()}>
            Set a password
          </Button>
        </>
      ) : (
        <form className="grid gap-4" onSubmit={submit}>
          {recoveryToken === null && <Field label="Current password" name="current_password" type="password" autoComplete="current-password" required />}
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
          <Failure failure={change.failure} />
          {change.done && (
            <p role="status" className="text-sm">
              Your password is changed, and you are signed out everywhere else.
            </p>
          )}
          <Button type="submit" variant="outline" disabled={change.busy}>
            {recoveryToken === null ? "Change password" : "Set password"}
          </Button>
        </form>
      )}
      {recoveryToken === null && hasPassword && (
        <p className="text-muted-foreground text-sm">
          Forgot it?{" "}
          <Button variant="link" className="h-auto p-0" disabled={email.busy} onClick={() => void sendLink()}>
            Email me a link to set a new one
          </Button>
        </p>
      )}
      <Failure failure={email.failure} />
      {email.done && recoveryToken === null && (
        <p role="status" className="text-sm">
          Check your email: its link brings you back here to set a password.
        </p>
      )}
    </section>
  );
}

function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const { accountDelete } = useAuth();
  const heading = useId();
  const [asking, setAsking] = useState(false);
  const { busy, failure, run } = useAttempt();

  // Once deleted, the user is signed out and this card renders nothing.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("current_password") ?? "");
    void run(() => accountDelete({ current_password: password || null }));
  };

  return (
    <section className="grid gap-4 border-t pt-6" aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-semibold">
        Delete account
      </h3>
      <p className="text-muted-foreground text-sm">Erases your account and signs you out everywhere. It cannot be undone.</p>
      {asking ? (
        <form className="grid gap-4" onSubmit={submit}>
          {hasPassword ? (
            <Field label="Password" name="current_password" type="password" autoComplete="current-password" autoFocus />
          ) : (
            <p className="text-muted-foreground text-sm">Without a password, this works only in the 10 minutes after you sign in.</p>
          )}
          <Failure failure={failure} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={busy} autoFocus={!hasPassword} onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              Delete my account
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="destructive" className="justify-self-start" onClick={() => setAsking(true)}>
          Delete account
        </Button>
      )}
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
    <section className="grid gap-3 border-t pt-6" aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-semibold">
        Where you are signed in
      </h3>
      <Failure failure={failure} />
      {sessions === undefined &&
        (failure === null ? (
          <p className="text-muted-foreground text-sm">Loading...</p>
        ) : (
          <Button variant="outline" size="sm" className="justify-self-start" onClick={retry}>
            Try again
          </Button>
        ))}
      {sessions !== undefined && (
        <ul className="divide-y rounded-lg border">
          {sessions.map((session) => {
            const at = SIGNED_IN_AT.format(new Date(session.started_at));
            return (
              <li key={session.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="grid">
                  <span className="text-sm font-medium">{session.current ? "This browser" : "Another browser or device"}</span>
                  <span className="text-muted-foreground text-xs tabular-nums">Signed in {at}</span>
                </span>
                <Button variant="ghost" size="sm" disabled={ending} aria-label={session.current ? "Sign out" : `Sign out the session signed in ${at}`} onClick={() => void end(session)}>
                  Sign out
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Failure({ failure }: { failure: unknown }) {
  if (failure === null) return null;
  return (
    <p role="alert" className="text-destructive text-sm">
      {errorMessage(failure)}
    </p>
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
