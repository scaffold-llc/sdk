import { COMMANDS, type ErrorCode, type Methods } from "./generated/methods.js";
import type { operations } from "./generated/openapi.js";
import type { RealtimeEvent, StoredFile } from "./generated/types.js";
import { zipFolder } from "./folder.js";

/** The API version this SDK was built for. */
export const API_VERSION = "2026-10-01";

export interface ScaffoldOptions {
  /** A token from Settings, then Apps and tokens. Defaults to `SCAFFOLD_TOKEN`. It acts as you in its workspace, so never send it to a browser. */
  token?: string;
  /** Defaults to `https://scaffold.llc`. Must be `https`, or `http` on `localhost`. */
  baseUrl?: string;
  /** Milliseconds per request. Defaults to `30000`. */
  timeout?: number;
  /** Retries for 429 and 5xx answers, timeouts and lost connections, with backoff or after the wait the answer asks for. An answer that asks for more than a minute is thrown, not waited for. Defaults to `2`. */
  maxRetries?: number;
  /** The API version every request sends as `Scaffold-Version`. Defaults to the SDK's own, `2026-10-01`. */
  version?: string;
  /** Your app's secret, for the `app_auth` methods its server calls for its users. Defaults to `SCAFFOLD_AUTH_SECRET`, which every server app gets. Never send it to a browser. */
  appSecret?: string;
}

/** What any one call takes as its options, in place of the client's own. */
export interface RequestOptions {
  /** Cancels the call and its retries: it then throws the signal's reason. Pass a route handler's `request.signal`, or abort when a page moves on. */
  signal?: AbortSignal;
  /** Milliseconds for each try of this call, in place of the client's `timeout`. */
  timeout?: number;
  /** Retries for this call, in place of the client's `maxRetries`. `0` sends it once. */
  maxRetries?: number;
}

export interface WriteOptions extends RequestOptions {
  /** A retried write with the same key returns the first result instead of running twice. Defaults to a new key per call, which the SDK's own retries reuse. */
  idempotencyKey?: string;
}

export interface AppServerOptions {
  /** The address of the user your server calls for, like its request's client IP, so each user spends their own rate limits rather than all of them your server's. Needs `appSecret`. */
  clientIp?: string;
}

export interface AppUserOptions {
  /** The access token of the user the call acts as, from `app_auth.sign_in`. Check one a request brought with `verifyAccessToken` first. */
  accessToken: string;
}

export interface SubscribeOptions {
  /** The user's access token, or a function that answers one, like the React kit's `getToken`. A stream ends when its token expires, so a function is asked again each time the stream is opened: answer a fresh token from it, or null once the user has signed out, which ends the subscription. */
  accessToken: string | (() => string | null | Promise<string | null>);
  /** Ends the subscription, as leaving the loop does. */
  signal?: AbortSignal;
}

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** A read that answers a page of `data`, paged by `starting_after`. */
  list?: boolean;
  /** A read that answers its items as a bare array. */
  items?: boolean;
  /** For such a read with more pages: each input field that asks for the next one, and the field of the last item it takes. */
  more?: Record<string, string>;
  /** The input field sent as the raw body, a zip, instead of the JSON body. */
  zip?: string;
  /** A write that takes `Idempotency-Key`, so sending it again never runs it twice. */
  idempotent?: boolean;
  /** An app user route the app's own server calls with its secret instead of a token. */
  appServer?: boolean;
  /** An app user route that acts as the user whose access token the call passes, or may name them another way when `"optional"`. */
  userToken?: boolean | "optional";
}

/** A failed call, with the same `type` as the HTTP error body. */
export class ScaffoldError extends Error {
  override name = "ScaffoldError";

  constructor(
    /** `0` when no answer came. */
    readonly status: number,
    /** `unexpected_response` when something other than Scaffold answered, like a proxy; `timeout` or `network` when no answer came within `timeout` or the connection failed. */
    readonly type: ErrorCode | "unexpected_response" | "timeout" | "network",
    message: string,
    /** The input field at fault, like `title`. */
    readonly param: string | undefined,
    /** What support finds the failure by: the error body's `request_id`, else the answer's `Request-Id` header. */
    readonly requestId: string | undefined,
    readonly details: unknown,
    /** Seconds the answer asked to wait before trying again: its `Retry-After`, else a 429's `RateLimit-Reset`. */
    readonly retryAfter: number | undefined,
    /** The docs on every error type and what to do about it. */
    readonly doc?: string,
  ) {
    super(message);
  }
}

/** One page when awaited; with `for await`, every item, fetching each next page as you reach it. */
export class List<Page, Item> implements PromiseLike<Page>, AsyncIterable<Item> {
  #first: Promise<Page> | undefined;

  /** `fetchPage` reads the first page, or the one the fields in `more` ask for. `read` answers a page's items, and those fields when a page may follow. */
  constructor(
    private readonly fetchPage: (more?: Input) => Promise<Page>,
    private readonly read: (page: Page) => { items: Item[]; more?: Input },
  ) {}

  then<A = Page, B = never>(onFulfilled?: ((page: Page) => A | PromiseLike<A>) | null, onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    this.#first ??= this.fetchPage();
    return this.#first.then(onFulfilled, onRejected);
  }

  catch<B = never>(onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<Page | B> {
    return this.then(undefined, onRejected);
  }

  finally(onFinally?: (() => void) | null): Promise<Page> {
    return this.then().finally(onFinally);
  }

  /** Every item of every page, as one array. */
  async all(): Promise<Item[]> {
    const items: Item[] = [];
    for await (const item of this) items.push(item);
    return items;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<Item> {
    for (let page = await this.then(); ; ) {
      const { items, more } = this.read(page);
      yield* items;
      if (!more) return;
      page = await this.fetchPage(more);
    }
  }
}

/** A page's items, and the input fields that ask for the page after it when one may follow. */
function pageOf(route: Route, input: Input, page: unknown): { items: unknown[]; more?: Input } {
  if (route.list) {
    const { data, has_more, next_cursor } = page as { data: unknown[]; has_more: boolean; next_cursor?: string | null };
    return { items: data, more: has_more && typeof next_cursor === "string" ? { starting_after: next_cursor } : undefined };
  }
  const items = page as Input[];
  const last = items[items.length - 1];
  if (!route.more || !last) return { items };
  // A list that reads either way goes on the way its input asked. An empty page ends it.
  const asks = Object.keys(route.more).find((field) => input[field] != null) ?? Object.keys(route.more)[0]!;
  return { items, more: { [asks]: last[route.more[asks]!] } };
}

type Input = Record<string, unknown>;
type CallOptions = WriteOptions & AppServerOptions & Partial<AppUserOptions>;

export interface Scaffold extends Methods {
  source: Methods["source"] & {
    /** Upload a folder as one zip, sent with `source.upload`. Leaves out `node_modules`, a `target` folder beside a `Cargo.toml`, folders whose name starts with a dot, like `.git`, and `.env`, `.env.local` and `.env.*.local` files, whose values belong in `env.set`. A link is refused. Needs Node, Bun or Deno. */
    upload(input: operations["source.upload"]["parameters"]["path"] & { dir: string }, options?: WriteOptions): ReturnType<Methods["source"]["upload"]>;
  };
  realtime: Methods["realtime"] & {
    /**
     * A channel's events as they come, for one of your app's users: each message published from now on, or how many this subscription skipped. Runs in a browser or on a server. When the stream ends or the connection drops it is opened again, so the loop runs until you leave it or `signal` aborts. A refusal that waiting will not change, like an expired token given as a string, throws a `ScaffoldError`. `GET /v1/projects/{project_id}/realtime/channels/{channel}`
     *
     * @example
     * for await (const event of scaffold.realtime.subscribe({ project_id, channel: "orders" }, { accessToken: () => session.access_token })) {
     *   if (event.type === "message") console.log(event.data);
     * }
     */
    subscribe(input: operations["realtime.subscribe"]["parameters"]["path"], options: SubscribeOptions): AsyncIterable<RealtimeEvent>;
  };
  storage: Methods["storage"] & {
    /**
     * Store one file in one call: signs a URL with `storage.upload_sign` and sends `body` to it. Its Content-Type is `content_type`, else the Blob's own, else `application/octet-stream`. A name a file holds already is refused.
     *
     * @example
     * const stored = await scaffold.storage.upload({ project_id, name: "avatars/ada.png", body: file });
     */
    upload(input: Parameters<Methods["storage"]["upload_sign"]>[0] & { body: FileBody; content_type?: string }, options?: WriteOptions): Promise<StoredFile>;
    /** Read one file in one call: signs a URL with `storage.download_sign` and answers its bytes as a Blob, whose `type` is the file's Content-Type. */
    download(input: Parameters<Methods["storage"]["download_sign"]>[0], options?: RequestOptions): Promise<Blob>;
  };
}

const SUBSCRIBE: Route = { method: "GET", path: "/v1/projects/{project_id}/realtime/channels/{channel}", userToken: true };
/** The longest a live stream stays quiet: Scaffold sends a comment every 15 seconds. */
const STREAM_QUIET_MS = 45_000;
const RECONNECT_MAX_SECONDS = 30;
/** The longest wait an answer may ask for and still be retried. A longer one is the caller's to plan. */
const RETRY_WAIT_MAX_SECONDS = 60;

/** The Scaffold API client: `scaffold.<resource>.<action>(input)` for every public command. */
export class Scaffold {
  readonly #token: string | undefined;
  readonly #baseUrl: string;
  readonly #timeout: number;
  readonly #maxRetries: number;
  readonly #version: string;
  readonly #appSecret: string | undefined;

  constructor(options: ScaffoldOptions = {}) {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    this.#token = options.token ?? env?.SCAFFOLD_TOKEN;
    this.#baseUrl = (options.baseUrl ?? "https://scaffold.llc").replace(/\/+$/, "");
    const { protocol, hostname } = new URL(this.#baseUrl);
    if (protocol !== "https:" && !(protocol === "http:" && LOOPBACK.has(hostname))) throw new TypeError(`baseUrl must be https, or http on localhost, not ${protocol}`);
    this.#timeout = options.timeout ?? 30_000;
    this.#maxRetries = options.maxRetries ?? 2;
    this.#version = options.version ?? API_VERSION;
    this.#appSecret = options.appSecret ?? env?.SCAFFOLD_AUTH_SECRET;
    for (const [resource, actions] of Object.entries(COMMANDS)) {
      const methods = Object.entries(actions as Record<string, Route>).map(([action, route]) => {
        const call = (input: Input = {}, options: CallOptions = {}) =>
          route.list || route.items
            ? new List(
                (more) => this.#call(route, { ...input, ...more }, options),
                (page) => pageOf(route, input, page),
              )
            : this.#call(route, input, options);
        return [action, call];
      });
      Object.assign(this, { [resource]: Object.fromEntries(methods) });
    }
    const source = this.source as unknown as Record<string, (input: Input, options?: CallOptions) => Promise<unknown>>;
    const { upload } = source;
    source.upload = async (input, options) => upload!(input.dir === undefined ? input : { project_id: input.project_id, archive: (await zipFolder(String(input.dir))).archive }, options);
    Object.assign(this.realtime, { subscribe: (input: Input, options: SubscribeOptions) => this.#subscribe(input, options) });
    const { upload_sign, download_sign } = this.storage;
    Object.assign(this.storage, {
      upload: async ({ body, content_type, ...input }: Parameters<typeof upload_sign>[0] & { body: FileBody; content_type?: string }, options?: WriteOptions) => uploadFile((await upload_sign(input, options)).url, body, { contentType: content_type, signal: options?.signal }),
      // The signed URL is its own permission, so the token stays out of both transfers.
      download: async (input: Parameters<typeof download_sign>[0], options?: RequestOptions) => {
        const { url } = await download_sign(input, options);
        const response = await fetch(url, { signal: options?.signal }).catch((caught: unknown) => {
          throw unanswered(caught, `the download of ${input.name}`, 0);
        });
        if (!response.ok) throw await failure(response);
        return response.blob();
      },
    });
  }

  /** The route's address, its path filled from `rest`, which keeps the fields the path did not take. */
  #url(route: Route, rest: Input): URL {
    const path = route.path.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = rest[name];
      if (value === undefined) throw new TypeError(`${route.method} ${route.path} needs ${name}`);
      delete rest[name];
      // The URL parser would read these as the current or parent folder and change the route.
      if (value === "." || value === "..") throw new TypeError(`${route.method} ${route.path} cannot take ${value} as ${name}`);
      return encodeURIComponent(String(value));
    });
    return new URL(this.#baseUrl + path);
  }

  async *#subscribe(input: Input, options: SubscribeOptions): AsyncGenerator<RealtimeEvent> {
    const url = this.#url(SUBSCRIBE, { ...input });
    const { signal } = options;
    if (!options.accessToken) throw new TypeError("realtime.subscribe acts as one of your app's users, so pass { accessToken }, the one app_auth.sign_in answered or a function that answers it");
    for (let failed = 0; !signal?.aborted; ) {
      const accessToken = typeof options.accessToken === "function" ? await options.accessToken() : options.accessToken;
      if (accessToken === null) return;
      const stream = new AbortController();
      const close = () => stream.abort();
      signal?.addEventListener("abort", close, { once: true });
      // Closes a stream that never answers, and then one that stays quiet past its keep-alive.
      let quiet = setTimeout(close, this.#timeout);
      let wait: number | undefined;
      try {
        const response = await fetch(url, { headers: { Accept: "text/event-stream", Authorization: `Bearer ${accessToken}`, "Scaffold-Version": this.#version }, redirect: "manual", signal: stream.signal });
        if (!response.ok || !response.body) {
          const error = await failure(response);
          // Signing in again, or closing another stream, is the caller's to do. Anything else passes.
          if (error.status < 500 && (error.status !== 429 || error.type === "too_many_streams")) throw error;
          wait = error.retryAfter;
          failed++;
        } else {
          failed = 0;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          for (let unread = ""; ; ) {
            clearTimeout(quiet);
            quiet = setTimeout(close, STREAM_QUIET_MS);
            const { done, value } = await reader.read();
            if (done) break;
            const events = (unread + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/);
            unread = events.pop()!;
            for (const event of events) {
              const data = event.split(/\r?\n/).flatMap((line) => (line.startsWith("data:") ? [line.slice(5).replace(/^ /, "")] : []));
              if (data.length) yield JSON.parse(data.join("\n")) as RealtimeEvent;
            }
          }
        }
      } catch (caught) {
        // A lost connection or a closed quiet stream is opened again. Anything else is the caller's.
        if (!(caught instanceof TypeError) && !(caught instanceof DOMException && caught.name === "AbortError")) throw caught;
        failed++;
      } finally {
        clearTimeout(quiet);
        signal?.removeEventListener("abort", close);
        // Leaving the loop ends here, which closes the stream.
        close();
      }
      await pause(wait ?? Math.min(backoff(failed), RECONNECT_MAX_SECONDS), signal);
    }
  }

  async #call(route: Route, input: Input, options: CallOptions): Promise<unknown> {
    const rest = { ...input };
    const url = this.#url(route, rest);
    const headers: Record<string, string> = { Accept: "application/json", "Scaffold-Version": this.#version };
    if (route.userToken) {
      if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;
      else if (route.userToken !== "optional") throw new TypeError(`${route.method} ${route.path} acts as one of your app's users, so pass { accessToken }, the one app_auth.sign_in answered`);
    } else if (!route.appServer && this.#token) headers.Authorization = `Bearer ${this.#token}`;
    if (route.appServer) {
      if (options.clientIp !== undefined && this.#appSecret === undefined) throw new TypeError(`clientIp needs appSecret or SCAFFOLD_AUTH_SECRET, so only your server can pass it`);
      if (this.#appSecret !== undefined) headers["Scaffold-App-Secret"] = this.#appSecret;
      if (options.clientIp !== undefined) headers["Scaffold-Client-Ip"] = options.clientIp;
    }
    if (route.idempotent) headers["Idempotency-Key"] = options.idempotencyKey ?? crypto.randomUUID();
    let body: BodyInit | undefined;
    if (route.method === "GET" || route.method === "DELETE") {
      // A query string has no null, so a null field is left out like an undefined one.
      for (const [key, value] of Object.entries(rest)) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    } else if (route.zip !== undefined) {
      headers["Content-Type"] = "application/zip";
      body = rest[route.zip] as BodyInit;
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(rest);
    }

    const { signal, timeout = this.#timeout, maxRetries = this.#maxRetries } = options;
    for (let attempt = 0; ; attempt++) {
      let error: ScaffoldError;
      try {
        signal?.throwIfAborted();
        const ends = AbortSignal.timeout(timeout);
        // A redirect would carry the app secret to wherever it points, so it fails as unexpected_response.
        const response = await fetch(url, { method: route.method, headers, body, redirect: "manual", signal: signal ? either(signal, ends) : ends });
        if (response.ok) return await (response.headers.get("Content-Type")?.includes("json") ? response.json() : response.blob());
        error = await failure(response);
        if (error.status === 401 && !route.appServer && !route.userToken && !this.#token) error.message = "no token was sent: pass { token } to new Scaffold() or set SCAFFOLD_TOKEN";
      } catch (caught) {
        // The caller's own abort is theirs to read, whatever its reason, and never retried.
        if (signal?.aborted) throw signal.reason;
        error = unanswered(caught, `${route.method} ${route.path}`, timeout);
      }
      // A 429 or 503 never ran. A 501 answers the same until the platform changes. Any other 5xx,
      // or no answer, is sent again only when that cannot run it twice.
      const retryable = error.status === 429 || error.status === 503 || ((error.status === 0 || (error.status >= 500 && error.status !== 501)) && (route.method === "GET" || route.idempotent));
      const wait = error.retryAfter ?? backoff(attempt);
      if (!retryable || attempt >= maxRetries || wait > RETRY_WAIT_MAX_SECONDS) throw error;
      await pause(wait, signal);
    }
  }
}

/** A file's bytes to store: a Blob or File, bytes, or text. */
export type FileBody = Blob | ArrayBuffer | Uint8Array | string;

export interface UploadFileOptions {
  /** The file's Content-Type. Defaults to the Blob's own, then `application/octet-stream`. */
  contentType?: string;
  /** Called with the bytes sent so far and the total: as they go where the runtime reports it, which browsers do, and once when all are sent. */
  onProgress?: (progress: { sent: number; total: number }) => void;
  /** Stops the upload. */
  signal?: AbortSignal;
}

/**
 * Sends one file to `url`, which `storage.upload_sign` signed, and answers the stored file. Made for a browser: your server signs the URL and hands it over, so no token of yours is here. Throws a `ScaffoldError` when the upload is refused, like a name a file holds already.
 *
 * @example
 * const stored = await uploadFile(url, input.files[0], { onProgress: ({ sent, total }) => (bar.value = sent / total) });
 */
export async function uploadFile(url: string, body: FileBody, options: UploadFileOptions = {}): Promise<StoredFile> {
  const contentType = options.contentType || (body instanceof Blob && body.type) || "application/octet-stream";
  const total = typeof body === "string" ? new TextEncoder().encode(body).length : body instanceof Blob ? body.size : body.byteLength;
  const reported = options.onProgress && typeof XMLHttpRequest === "function";
  const sent = reported ? putWithProgress(url, body, contentType, options) : fetch(url, { method: "PUT", headers: { "Content-Type": contentType }, body: body as BodyInit, signal: options.signal });
  const response = await sent.catch((caught: unknown) => {
    // A lost connection is a ScaffoldError like any other call's. An abort is thrown as it is.
    throw caught instanceof TypeError ? unanswered(caught, "the upload", 0) : caught;
  });
  if (!response.ok) throw await failure(response);
  options.onProgress?.({ sent: total, total });
  return (await response.json()) as StoredFile;
}

/** A PUT that reports its progress, which `fetch` cannot, and answers as `fetch` does. */
function putWithProgress(url: string, body: FileBody, contentType: string, { onProgress, signal }: UploadFileOptions): Promise<Response> {
  return new Promise((resolve, reject) => {
    const aborted = () => (signal?.reason as unknown) ?? new DOMException("The upload was aborted", "AbortError");
    if (signal?.aborted) return reject(aborted());
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    request.upload.onprogress = ({ loaded, total }) => onProgress?.({ sent: loaded, total });
    // A Response refuses a body, even an empty one, beside a status that has none.
    request.onload = () => resolve(new Response(request.responseText || null, { status: request.status, headers: { "Content-Type": request.getResponseHeader("Content-Type") ?? "" } }));
    request.onerror = () => reject(new TypeError("the connection failed"));
    request.onabort = () => reject(aborted());
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body as XMLHttpRequestBodyInit);
  });
}

/** A call that got no answer as a ScaffoldError: `timeout` past `timeout` ms, `network` when the connection failed. Anything else is thrown as it is. */
export function unanswered(caught: unknown, call: string, timeout: number): ScaffoldError {
  if (caught instanceof DOMException && caught.name === "TimeoutError") return new ScaffoldError(0, "timeout", `${call} got no answer within ${timeout} ms`, undefined, undefined, undefined, undefined);
  if (!(caught instanceof TypeError)) throw caught;
  const reason = caught.cause instanceof Error ? caught.cause.message : caught.message;
  const error = new ScaffoldError(0, "network", `${call} could not reach Scaffold: ${reason}`, undefined, undefined, undefined, undefined);
  error.cause = caught;
  return error;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Seconds before retry `attempt + 1` when the answer named no wait: about 0.5, 1, 2 and on, with jitter. */
const backoff = (attempt: number) => 0.5 * 2 ** attempt * (0.5 + Math.random() / 2);

/** A signal that aborts with the reason of whichever of `signal` and `timeout` aborts first. */
function either(signal: AbortSignal, timeout: AbortSignal): AbortSignal {
  // The edge runtime Next.js runs edge routes in has no AbortSignal.any.
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, timeout]);
  const both = new AbortController();
  for (const each of [signal, timeout]) {
    if (each.aborted) both.abort(each.reason);
    // The timeout always fires, so a long-lived signal keeps no listener past it.
    else each.addEventListener("abort", () => both.abort(each.reason), { once: true, signal: both.signal });
  }
  return both.signal;
}

/** Waits `seconds`, or until `signal` aborts. */
const pause = (seconds: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, seconds * 1000);
    signal?.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

export async function failure(response: Response): Promise<ScaffoldError> {
  const text = await response.text();
  const seconds = (name: string) => {
    const header = response.headers.get(name);
    return header === null || Number.isNaN(Number(header)) ? undefined : Number(header);
  };
  const retryAfter = seconds("Retry-After") ?? (response.status === 429 ? seconds("RateLimit-Reset") : undefined);
  const requestId = response.headers.get("Request-Id") ?? undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const error = (parsed as { error?: { type?: unknown; message?: unknown; param?: unknown; request_id?: unknown; details?: unknown; doc?: unknown } } | undefined)?.error;
  if (typeof error?.type === "string" && typeof error.message === "string") {
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);
    return new ScaffoldError(response.status, error.type as ErrorCode, error.message, text(error.param), text(error.request_id) ?? requestId, error.details, retryAfter, text(error.doc));
  }
  return new ScaffoldError(response.status, "unexpected_response", `HTTP ${response.status}: ${text.slice(0, 200)}`, undefined, requestId, undefined, retryAfter);
}
