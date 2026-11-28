import type { WebhookEventType } from "./generated/types.js";

/** Thrown when a signature does not prove Scaffold sent the request: answer 400 and do nothing else. */
export class SignatureError extends Error {
  override name = "SignatureError";
}

/** What each webhook event type carries as `data`. A new type fails to compile until it is here. */
interface WebhookData {
  "deploy.live": { deploy_id: string; replaced: string | null };
  "deploy.failed": { deploy_id: string };
  "deploy.rolled_back": { deploy_id: string; replaced: string | null };
  "app_user.signed_up": { user_id: string };
  "app_user.deleted": { user_id: string };
  ping: Record<string, never>;
}

/** One webhook as an endpoint gets it. Checking `type` narrows `data`. */
export type WebhookEvent = { [Type in WebhookEventType]: { id: string; type: Type; created_at: string; project_id: string; data: WebhookData[Type] } }[WebhookEventType];

/** One cron run as the app's path gets it. `fire_id` is the same when a run is sent again. */
export interface CronRun {
  cron_job_id: string;
  fire_id: string;
  scheduled_at: string;
}

export interface VerifyWebhookOptions {
  /** Seconds a signature stays good for. Defaults to `300`. */
  tolerance?: number;
}

export interface VerifyCronRunOptions {
  /** The app's own address. Defaults to `SCAFFOLD_APP_URL`, which every app gets. */
  appUrl?: string;
  /** The address that issues the project's tokens. Defaults to `SCAFFOLD_AUTH_URL`, which every app gets. */
  authUrl?: string;
}

/** A request body as it arrived, before any JSON parser changed it. A Node `Buffer` is a `Uint8Array`. */
export type RawBody = string | Uint8Array | ArrayBuffer;

const encoder = new TextEncoder();
const bytesOf = (body: RawBody): Uint8Array<ArrayBuffer> => (typeof body === "string" ? encoder.encode(body) : body instanceof ArrayBuffer ? new Uint8Array(body) : Uint8Array.from(body));
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

function json<Value>(bytes: Uint8Array, what: string): Value {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as Value;
  } catch {
    throw new SignatureError(`${what} is not JSON`);
  }
}

/**
 * The event in `body` once `signature` proves Scaffold sent it: a webhook's `Scaffold-Signature` under its endpoint's signing secret, or a forwarded Stripe event's `Stripe-Signature` under `SCAFFOLD_STRIPE_WEBHOOK_SECRET`. Pass the raw body, read before any JSON parser. Throws a `SignatureError` otherwise.
 *
 * @example
 * // A Next.js route handler, or any handler with a Request
 * export async function POST(request: Request) {
 *   const event = await verifyWebhook(await request.text(), request.headers.get("scaffold-signature"), process.env.WEBHOOK_SECRET!);
 *   if (event.type === "deploy.live") console.log(`Deploy ${event.data.deploy_id} is live`);
 *   return new Response(null, { status: 204 });
 * }
 */
export async function verifyWebhook<Event = WebhookEvent>(body: RawBody, signature: string | null | undefined, secret: string, options: VerifyWebhookOptions = {}): Promise<Event> {
  if (!secret) throw new TypeError("verifyWebhook needs the signing secret: the one Add endpoint showed, or SCAFFOLD_STRIPE_WEBHOOK_SECRET for a Stripe event");
  const parts = (signature ?? "").split(",").map((part) => part.trim().split("="));
  const at = parts.find(([name]) => name === "t")?.[1] ?? "";
  // Stripe sends one v1 per live secret while a secret is being rolled, so any may match.
  const candidates = parts.flatMap(([name, value]) => (name === "v1" && value !== undefined && /^([0-9a-f]{2})+$/i.test(value) ? [value] : []));
  if (!/^\d+$/.test(at) || candidates.length === 0) throw new SignatureError("the signature header is missing or is not t=<unix seconds>,v1=<hex>");
  const tolerance = options.tolerance ?? 300;
  if (Math.abs(Date.now() / 1000 - Number(at)) > tolerance) throw new SignatureError(`the signature's time is over ${tolerance} seconds from now`);
  const payload = bytesOf(body);
  const prefix = encoder.encode(`${at}.`);
  const signed = new Uint8Array(prefix.length + payload.length);
  signed.set(prefix);
  signed.set(payload, prefix.length);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const candidate of candidates) {
    const mac = Uint8Array.from(candidate.match(/../g)!, (pair) => Number.parseInt(pair, 16));
    if (await crypto.subtle.verify("HMAC", key, mac, signed)) return json<Event>(payload, "the signed body");
  }
  throw new SignatureError("the signature does not match the body under this secret");
}

/**
 * The cron run in `body` once `signature`, its `Scaffold-Signature`, proves Scaffold sent it to `path`, the job's path like `/api/cron`. Pass the raw body, read before any JSON parser. Throws a `SignatureError` otherwise. `fire_id` stays the same when a run is sent again, so use it to run each one once.
 *
 * @example
 * export async function POST(request: Request) {
 *   const run = await verifyCronRun(await request.text(), request.headers.get("scaffold-signature"), "/api/cron");
 *   console.log(`Run ${run.fire_id}, due at ${run.scheduled_at}`);
 *   return new Response(null, { status: 204 });
 * }
 */
export async function verifyCronRun(body: RawBody, signature: string | null | undefined, path: string, options: VerifyCronRunOptions = {}): Promise<CronRun> {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const appUrl = options.appUrl ?? env?.SCAFFOLD_APP_URL;
  const authUrl = options.authUrl ?? env?.SCAFFOLD_AUTH_URL;
  if (!appUrl || !authUrl) throw new TypeError("verifyCronRun needs appUrl and authUrl, or SCAFFOLD_APP_URL and SCAFFOLD_AUTH_URL, which every deployed app gets");
  const payload = bytesOf(body);
  const claims = await verifyJwt(signature ?? "", authUrl, appUrl.replace(/\/+$/, "") + path);
  if (claims.body_sha256 !== hex(await crypto.subtle.digest("SHA-256", payload))) throw new SignatureError("the signature is for another body");
  return json<CronRun>(payload, "the signed body");
}

const KEYS_MAX_AGE_MS = 10 * 60_000;
/** How soon after a read a key id the project does not have may cause another, so forged ids cannot flood it. */
const KEYS_COOLDOWN_MS = 30_000;

const keysByIssuer = new Map<string, { keys: Map<string, CryptoKey>; readAt: number }>();

/** The issuer's public key `kid`, from its JWKS. A new `kid` reads the JWKS again, as after a key change. */
async function signingKey(issuer: string, kid: string): Promise<CryptoKey | undefined> {
  const known = keysByIssuer.get(issuer);
  const age = known ? Date.now() - known.readAt : Infinity;
  if (known && age < KEYS_MAX_AGE_MS && (known.keys.has(kid) || age < KEYS_COOLDOWN_MS)) return known.keys.get(kid);
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/jwks.json`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`could not read the project's keys from ${url}: HTTP ${response.status}`);
  const { keys } = (await response.json()) as { keys: { kid: string; kty: string; crv: string; x: string; y: string }[] };
  const imported = new Map<string, CryptoKey>();
  for (const { kid, kty, crv, x, y } of keys) imported.set(kid, await crypto.subtle.importKey("jwk", { kty, crv, x, y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]));
  keysByIssuer.set(issuer, { keys: imported, readAt: Date.now() });
  return imported.get(kid);
}

function base64Url(text: string): Uint8Array<ArrayBuffer> {
  try {
    if (!/^[\w-]+$/.test(text)) throw new TypeError("not base64url");
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  } catch {
    throw new SignatureError("the signature is not a JWT");
  }
}

/** The claims of `token` once one of `issuer`'s keys signed it for `audience` and it is in date. Only ES256 is taken, so a token naming `none` or a shared secret is refused. */
async function verifyJwt(token: string, issuer: string, audience: string): Promise<Record<string, unknown>> {
  const [header, payload, signature, extra] = token.split(".");
  if (!header || !payload || !signature || extra !== undefined) throw new SignatureError("the signature is missing or is not a JWT");
  const { alg, kid } = json<{ alg?: unknown; kid?: unknown }>(base64Url(header), "the signature's header");
  if (alg !== "ES256" || typeof kid !== "string") throw new SignatureError("the signature is not an ES256 JWT with a key id");
  const key = await signingKey(issuer, kid);
  if (!key || !(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, base64Url(signature), encoder.encode(`${header}.${payload}`)))) throw new SignatureError("none of the project's keys signed this");
  const claims = json<Record<string, unknown>>(base64Url(payload), "the signature's claims");
  if (claims.iss !== issuer) throw new SignatureError("the signature is from another project");
  if (claims.aud !== audience) throw new SignatureError(`the signature is for ${String(claims.aud)}, not ${audience}`);
  if (typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000) throw new SignatureError("the signature has expired");
  return claims;
}
