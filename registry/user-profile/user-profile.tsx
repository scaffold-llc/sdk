"use client";

import { errorMessage, useAuth, type AppSessionInfo } from "@scaffold-llc/sdk/react";
import { useCallback, useEffect, useId, useState, type ComponentProps, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface UserProfileProps {
  className?: string;
}

/** The signed-in user's account: who they are, a password change, and every place they are signed in, each of which they can sign out. It renders nothing for anyone else. */
export function UserProfile({ className }: UserProfileProps) {
  const { user } = useAuth();
  // A password change ends the user's other sessions, so the list loads again after one.
  const [changes, setChanges] = useState(0);
  if (!user) return null;
  return (
    <Card className={cn("w-full max-w-lg", className)}>
      <CardHeader>
        <CardTitle className="text-xl">Account</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6">
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {user.name && (
            <>
              <dt className="text-muted-foreground">Name</dt>
              <dd className="break-words">{user.name}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Email</dt>
          <dd className="break-words">{user.email}</dd>
        </dl>
        <PasswordChange onChanged={() => setChanges((count) => count + 1)} />
        <Sessions key={changes} />
      </CardContent>
    </Card>
  );
}

function PasswordChange({ onChanged }: { onChanged: () => void }) {
  const { passwordChange } = useAuth();
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [changed, setChanged] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setFailure(null);
    setChanged(false);
    try {
      await passwordChange({ current_password: String(fields.get("current_password")), password: String(fields.get("password")) });
      form.reset();
      setChanged(true);
      onChanged();
    } catch (caught) {
      setFailure(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-4 border-t pt-6" aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-semibold">
        Password
      </h3>
      <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
        <Field label="Current password" name="current_password" type="password" autoComplete="current-password" required />
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
        {failure !== null && (
          <p role="alert" className="text-destructive text-sm">
            {errorMessage(failure)}
          </p>
        )}
        {changed && (
          <p role="status" className="text-sm">
            Your password is changed, and you are signed out everywhere else.
          </p>
        )}
        <Button type="submit" variant="outline" disabled={busy}>
          Change password
        </Button>
      </form>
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
      {failure !== null && (
        <p role="alert" className="text-destructive text-sm">
          {errorMessage(failure)}
        </p>
      )}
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
