import { API_VERSION, failure, unanswered } from "../client.js";
import { APP_USER_ROUTES } from "../generated/app_user.js";
import type { operations } from "../generated/openapi.js";

export type AppUserCommand = keyof typeof APP_USER_ROUTES;
type JsonBody<Operation> = Operation extends { requestBody: { content: { "application/json": infer Body } } } ? Body : unknown;
/** A command's path and body fields in one object, as every SDK method takes them. */
export type AppUserInput<Command extends AppUserCommand> = operations[Command]["parameters"]["path"] & JsonBody<operations[Command]>;
export type AppUserAnswer<Command extends AppUserCommand> = operations[Command] extends { responses: { 200: { content: { "application/json": infer Answer } } } } ? Answer : never;

const TIMEOUT_MS = 30_000;

/**
 * Calls a route of the app's own users from a page, with a user's access token once they are signed in.
 * It never retries: a person is waiting, and a refusal like a lockout names its own wait.
 */
export async function appUserCall<Command extends AppUserCommand>(baseUrl: string, command: Command, input: AppUserInput<Command>, accessToken?: string): Promise<AppUserAnswer<Command>> {
  const { method, path } = APP_USER_ROUTES[command];
  const body: Record<string, unknown> = { ...input };
  const url = path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = body[name];
    delete body[name];
    return encodeURIComponent(String(value));
  });
  const headers: Record<string, string> = { Accept: "application/json", "Scaffold-Version": API_VERSION };
  if (accessToken !== undefined) headers.Authorization = `Bearer ${accessToken}`;
  // Like the server client: every write sends JSON, an empty object when it has no fields.
  const sendsBody = method !== "GET" && method !== "DELETE";
  if (sendsBody) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(baseUrl + url, { method, headers, body: sendsBody ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (caught) {
    throw unanswered(caught, `${method} ${path}`, TIMEOUT_MS);
  }
  if (!response.ok) throw await failure(response);
  return (await response.json()) as AppUserAnswer<Command>;
}
