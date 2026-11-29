import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import type { AppSessionInfo } from "../generated/types.js";
import { Button, Field, Notice, readable, TextLink } from "./parts.js";
import { useAuth, useRoot } from "./provider.js";

export interface UserProfileProps {
  className?: string;
}

/** The signed-in user's account: who they are, a password change, and every place they are signed in, each of which they can sign out. It renders nothing for anyone else. */
export function UserProfile({ className }: UserProfileProps) {
  const root = useRoot("UserProfile", "scaffold-card", className);
  const { user } = useAuth();
  // A password change ends the user's other sessions, so the list loads again after one.
  const [changes, setChanges] = useState(0);
  if (!user) return null;
  return (
    <div {...root} data-wide="">
      <h2 className="scaffold-title">Account</h2>
      <dl className="scaffold-facts">
        {user.name && (
          <>
            <dt>Name</dt>
            <dd>{user.name}</dd>
          </>
        )}
        <dt>Email</dt>
        <dd>{user.email}</dd>
      </dl>
      <PasswordChange onChanged={() => setChanges((count) => count + 1)} />
      <Sessions key={changes} />
    </div>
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
    <section className="scaffold-section" aria-labelledby={heading}>
      <h3 className="scaffold-subtitle" id={heading}>
        Password
      </h3>
      <form className="scaffold-form" onSubmit={(event) => void submit(event)}>
        <Field label="Current password" name="current_password" type="password" autoComplete="current-password" required />
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
        {failure !== null && <Notice tone="danger">{readable(failure)}</Notice>}
        {changed && <Notice tone="success">Your password is changed, and you are signed out everywhere else.</Notice>}
        <Button type="submit" variant="secondary" block disabled={busy}>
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
