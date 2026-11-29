import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Scaffold, ScaffoldError } from "../client.js";
import type { RealtimeEvent } from "../generated/types.js";
import { askAppServer, explain } from "./app_server.js";
import { Button, Notice } from "./parts.js";
import { useKit, useRoot, useUser } from "./provider.js";

const REOPEN_MS = 5_000;
const NOT_LOADED = "This could not be loaded. Try again.";

/**
 * Calls `onEvent` with each event of one of your app's realtime channels while a user is signed in: a `message` with the `data` your server published, or `skipped` with how many this page missed.
 * Any signed-in user can follow any channel, so publish nothing private to one. Answers why Scaffold refused the channel, like too many open at once, or null.
 */
export function useChannel(channel: string | undefined, onEvent: (event: RealtimeEvent) => void): ScaffoldError | null {
  const { auth, projectId, baseUrl } = useKit("useChannel");
  const userId = useUser().user?.id;
  const [refusal, setRefusal] = useState<ScaffoldError | null>(null);
  const latest = useRef(onEvent);
  useEffect(() => {
    latest.current = onEvent;
  });

  useEffect(() => {
    if (channel === undefined || userId === undefined) return;
    const closed = new AbortController();
    const scaffold = new Scaffold({ baseUrl });
    const follow = async () => {
      while (!closed.signal.aborted) {
        try {
          for await (const event of scaffold.realtime.subscribe({ project_id: projectId, channel }, { accessToken: auth.getToken, signal: closed.signal })) latest.current(event);
          return;
        } catch (error) {
          if (closed.signal.aborted) return;
          // Only a token renewal that found no connection is worth waiting out: a refusal stays one.
          if (!(error instanceof ScaffoldError)) throw error;
          if (error.status !== 0) return setRefusal(error);
          await new Promise((resolve) => setTimeout(resolve, REOPEN_MS));
        }
      }
    };
    void follow();
    return () => {
      closed.abort();
      setRefusal(null);
    };
  }, [auth, projectId, baseUrl, channel, userId]);

  return refusal;
}

export interface LiveOptions {
  /** The realtime channel your server publishes to when the answer changes, like `notes`. Left out, it loads once, when the page comes back into view and on `reload`. */
  channel?: string;
}

export interface Live<Data> {
  /** What your route last answered, kept while it loads again. Undefined until the first answer. */
  data: Data | undefined;
  /** True until the first answer or failure. */
  isLoading: boolean;
  /** Why the last load failed, in words for the person, or null. */
  error: string | null;
  /** Load again now. */
  reload: () => void;
}

/**
 * What a route of your own server answers to a GET with the signed-in user's access token, loaded again whenever your server publishes to `channel`.
 * The channel only says that something changed and the data comes from your server, so each user sees what your route lets them. A null `endpoint` loads nothing.
 */
export function useLive<Data = unknown>(endpoint: string | null, { channel }: LiveOptions = {}): Live<Data> {
  const { auth } = useKit("useLive");
  const { isLoaded, user } = useUser();
  // An answer belongs to the user and route it was loaded for, so the next user never sees the last one's.
  const key = `${user?.id ?? ""} ${endpoint}`;
  const [answer, setAnswer] = useState<{ key: string; data: Data | undefined; error: string | null } | null>(null);
  const load = useRef(() => {});

  useEffect(() => {
    if (!isLoaded || endpoint === null) return;
    let current = true;
    let busy = false;
    let again = false;
    // One load at a time: every ask during one is answered by a single load after it.
    const run = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      do {
        again = false;
        try {
          const data = (await askAppServer(endpoint, await auth.getToken(), NOT_LOADED)) as Data;
          if (current) setAnswer({ key, data, error: null });
        } catch (error) {
          if (current) setAnswer((last) => ({ key, data: last?.key === key ? last.data : undefined, error: explain(error, NOT_LOADED) }));
        }
      } while (again && current);
      busy = false;
    };
    // A stream opened again says nothing of what was published meanwhile, and a page out of view may have slept through it.
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    load.current = () => void run();
    void run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      current = false;
      load.current = () => {};
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [auth, endpoint, isLoaded, key]);

  useChannel(endpoint === null ? undefined : channel, () => load.current());
  const reload = useCallback(() => load.current(), []);
  const mine = answer?.key === key ? answer : null;
  return { data: mine?.data, isLoading: mine === null && endpoint !== null, error: mine?.error ?? null, reload };
}

export interface LiveListProps<Row> {
  /** Your server's route that answers the rows for the signed-in user: a JSON array, or `{ data: [...] }`. */
  endpoint: string;
  /** The realtime channel your server publishes to when the rows change. */
  channel?: string;
  /** What one row shows. */
  children: (row: Row) => ReactNode;
  /** What tells rows apart. Defaults to a row's `id`, then its place in the list. */
  rowKey?: (row: Row) => string | number;
  /** Shown in place of the list while it has no rows. */
  empty?: ReactNode;
  className?: string;
}

/** A list of rows from your own server that loads again when your server publishes to `channel`, so everyone looking at it sees a change as it happens. */
export function LiveList<Row = Record<string, unknown>>({ endpoint, channel, children, rowKey, empty = "Nothing here yet.", className }: LiveListProps<Row>) {
  const root = useRoot("LiveList", "scaffold-live", className);
  const { data, isLoading, error, reload } = useLive<Row[] | { data?: Row[] }>(endpoint, { channel });
  const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : undefined;
  const failure = error ?? (isLoading || rows ? null : NOT_LOADED);
  const keyOf = (row: Row, place: number) => {
    const id = rowKey ? rowKey(row) : (row as { id?: unknown } | null)?.id;
    return typeof id === "string" || typeof id === "number" ? id : place;
  };
  return (
    <div {...root} aria-busy={isLoading}>
      {failure !== null && (
        <div className="scaffold-row">
          <Notice tone="danger">{failure}</Notice>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {isLoading && <p className="scaffold-text">Loading...</p>}
      {rows?.length === 0 && <div className="scaffold-text">{empty}</div>}
      {rows !== undefined && rows.length > 0 && (
        <ul className="scaffold-list">
          {rows.map((row, place) => (
            <li key={keyOf(row, place)} className="scaffold-list-row">
              {children(row)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
