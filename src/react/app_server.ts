import { ScaffoldError } from "../client.js";
import { readable } from "./parts.js";

const UNREACHED = "We could not reach the server. Check your connection and try again.";

/**
 * A call to the app's own server as the signed-in user: a POST of `body` as JSON, or a GET without one.
 * Throws an Error whose message is for the person: what the server said in `{ error: { message } }`, else `otherwise`.
 */
export async function askAppServer(endpoint: string, token: string | null, otherwise: string, body?: unknown): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(endpoint, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => undefined);
  if (!response) throw new Error(UNREACHED);
  const answer = (await response.json().catch(() => null)) as { error?: { message?: unknown } } | null;
  if (!response.ok) throw new Error(typeof answer?.error?.message === "string" ? answer.error.message : otherwise);
  return answer;
}

/** A failure in words for the person: Scaffold's as a sentence, the app's own server's as it said it. */
export const explain = (error: unknown, otherwise: string): string => (error instanceof ScaffoldError ? readable(error) : error instanceof Error ? error.message : otherwise);
