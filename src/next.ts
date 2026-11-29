import { cookies, headers } from "next/headers.js";
import { NextResponse, type NextRequest } from "next/server.js";
import { Scaffold, ScaffoldError } from "./client.js";
import type { AppSession, AppUser, SecondFactorNeeded } from "./generated/types.js";
import { SignatureError, verifyAccessToken, type AccessTokenClaims } from "./signatures.js";

export interface ScaffoldAuthOptions {
  /** Path prefixes only a signed-in user may open, like `["/dashboard"]`. The proxy sends anyone else to `signInPath`. */
  protect?: string[];
  /** Where the proxy sends a signed-out visitor of a protected path, with the path they asked for as `next`. Defaults to `/sign-in`. */
  signInPath?: string;
  /** The project whose users sign in. Defaults to `SCAFFOLD_PROJECT_ID`, which every app gets. */
  projectId?: string;
  /** Your app's secret. Defaults to `SCAFFOLD_AUTH_SECRET`, which every server app gets. With it, each visitor spends their own sign-in limits. */
  appSecret?: string;
  /** Defaults to `https://scaffold.llc`. */
  baseUrl?: string;
  /** The address that issues the project's tokens. Defaults to `SCAFFOLD_AUTH_URL`, which every app gets. */
  authUrl?: string;
}

type Fields<Input> = Omit<Input, "project_id">;
type SignInInput = Fields<Parameters<Scaffold["app_auth"]["sign_in"]>[0]>;
type VerifyInput = Fields<Parameters<Scaffold["app_auth"]["verify"]>[0]>;
type SignInVerifyInput = Fields<Parameters<Scaffold["app_auth"]["sign_in_verify"]>[0]>;
type CookieJar = { set(name: string, value: string, options: ReturnType<typeof cookie>): unknown; delete(name: string): unknown };

const ACCESS_COOKIE = "scaffold_access";
const REFRESH_COOKIE = "scaffold_refresh";
// As long as the platform keeps a refresh token working.
const REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
// A token this close to its end may expire while the page renders.
const REFRESH_MARGIN_SECONDS = 60;
// Requests that still carry a spent refresh token share its renewal for as long as the platform would
// take that token back.
const RENEWAL_SHARED_MS = 10_000;

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const cookie = (maxAge: number) => ({ httpOnly: true, secure: env().NODE_ENV !== "development", sameSite: "lax" as const, path: "/", maxAge });
/** Whether a refresh was refused for good: the session ended, or its project is gone. */
const ended = (error: unknown) => error instanceof ScaffoldError && [401, 403, 404].includes(error.status);

function keep(jar: CookieJar, session: AppSession): void {
  jar.set(ACCESS_COOKIE, session.access_token, cookie(session.expires_in));
  jar.set(REFRESH_COOKIE, session.refresh_token, cookie(REFRESH_MAX_AGE_SECONDS));
}

function forget(jar: CookieJar): void {
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

/**
 * App auth for a Next.js App Router app: the session lives in httpOnly cookies, `proxy` renews it before a page renders, and server code reads who is signed in with `currentUser`.
 *
 * @example
 * // auth.ts
 * export const { currentUser, accessToken, signIn, verify, saveSession, signOut, proxy } = scaffoldAuth({ protect: ["/dashboard"] });
 *
 * // proxy.ts
 * export { proxy } from "./auth";
 * export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
 */
export function scaffoldAuth(options: ScaffoldAuthOptions = {}) {
  const signInPath = options.signInPath ?? "/sign-in";
  const protect = (options.protect ?? []).map((prefix) => prefix.replace(/\/+$/, ""));
  const appSecret = () => options.appSecret ?? env().SCAFFOLD_AUTH_SECRET;
  const projectId = () => {
    const id = options.projectId ?? env().SCAFFOLD_PROJECT_ID;
    if (!id) throw new TypeError("scaffoldAuth needs projectId, or SCAFFOLD_PROJECT_ID, which every deployed app gets");
    return id;
  };
  let client: Scaffold | undefined;
  const scaffold = () => (client ??= new Scaffold({ baseUrl: options.baseUrl, appSecret: appSecret() }));
  const claimsOf = (token: string) => verifyAccessToken(token, { projectId: projectId(), authUrl: options.authUrl });
  const signedOut = (error: unknown): null => {
    if (error instanceof SignatureError) return null;
    throw error;
  };

  /** Who sent a request: an `Authorization: Bearer` header, as the React kit's `getToken` sends, or else the session cookie. */
  async function signedIn(): Promise<{ token: string; claims: AccessTokenClaims } | null> {
    const bearer = (await headers()).get("authorization")?.replace(/^Bearer +/i, "");
    const token = bearer || (await cookies()).get(ACCESS_COOKIE)?.value;
    if (!token) return null;
    const claims = await claimsOf(token).catch(signedOut);
    return claims && { token, claims };
  }

  // The platform's nginx appends the visitor's address to X-Forwarded-For, so the last entry is the one a
  // visitor cannot choose. Passing it needs the app's secret.
  async function clientIp(): Promise<string | undefined> {
    if (appSecret() === undefined) return undefined;
    return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || undefined;
  }

  /** Keep a session in cookies, from any way of signing in, and answer its user. Only in a Server Function or route handler. */
  async function saveSession(session: AppSession): Promise<AppUser> {
    keep(await cookies(), session);
    return session.user;
  }

  /** Keeps a session, or answers the challenge of a user with two-factor on for `signInVerify`. */
  async function saveOrAsk(answer: AppSession | SecondFactorNeeded): Promise<AppUser | SecondFactorNeeded> {
    return "challenge" in answer ? answer : saveSession(answer);
  }

  // Each refresh token works once, and the platform ends the session when a spent one comes back later, so
  // parallel requests share one renewal. Shared within this server process only.
  const renewals = new Map<string, Promise<AppSession | null>>();
  function renew(refreshToken: string): Promise<AppSession | null> {
    let renewal = renewals.get(refreshToken);
    if (!renewal) {
      renewal = scaffold()
        .app_auth.token_refresh({ project_id: projectId(), refresh_token: refreshToken })
        .catch((error: unknown) => {
          if (ended(error)) return null;
          throw error;
        });
      renewals.set(refreshToken, renewal);
      renewal.then(
        () => setTimeout(() => renewals.delete(refreshToken), RENEWAL_SHARED_MS),
        () => renewals.delete(refreshToken),
      );
    }
    return renewal;
  }

  return {
    /** Who is signed in, for a server component, route handler or Server Function, or null. Checks the token's signature here, with no call to Scaffold. A Server Function must check it itself: the proxy does not guard them. */
    currentUser: async (): Promise<AccessTokenClaims | null> => (await signedIn())?.claims ?? null,

    /** The signed-in user's access token, for calls that act as them like `app_auth.user_get`, or null. */
    accessToken: async (): Promise<string | null> => (await signedIn())?.token ?? null,

    /** Sign in with email and password in a Server Function or route handler. Answers the user and never the tokens, so it is safe to return to a page, or for a user with two-factor on a `challenge` for `signInVerify`. Throws a `ScaffoldError` for a wrong password, an unconfirmed address or a lockout. */
    signIn: async (input: SignInInput): Promise<AppUser | SecondFactorNeeded> => saveOrAsk(await scaffold().app_auth.sign_in({ ...input, project_id: projectId() }, { clientIp: await clientIp() })),

    /** Sign in with the address and code, or the link's token, of a confirmation or magic link email, in a Server Function or route handler. Like `signIn`, a user with two-factor on gets a `challenge`. */
    verify: async (input: VerifyInput): Promise<AppUser | SecondFactorNeeded> => saveOrAsk(await scaffold().app_auth.verify({ ...input, project_id: projectId() }, { clientIp: await clientIp() })),

    /** Finish a sign-in that answered a `challenge`, with a code from the user's authenticator app or a recovery code. */
    signInVerify: async (input: SignInVerifyInput): Promise<AppUser> => saveSession(await scaffold().app_auth.sign_in_verify({ ...input, project_id: projectId() }, { clientIp: await clientIp() })),

    saveSession,

    /** End the session at Scaffold and delete its cookies, in a Server Function or route handler. It ends also after the access token has expired, by the refresh token. The cookies go even when Scaffold cannot be reached. */
    signOut: async (): Promise<void> => {
      const jar = await cookies();
      const accessToken = jar.get(ACCESS_COOKIE)?.value;
      const refreshToken = jar.get(REFRESH_COOKIE)?.value;
      try {
        if (accessToken || refreshToken) await scaffold().app_auth.sign_out({ project_id: projectId(), refresh_token: refreshToken }, { accessToken });
      } catch (error) {
        if (!(error instanceof ScaffoldError)) throw error;
      } finally {
        forget(jar);
      }
    },

    /** For `proxy.ts`: renews a session about to expire, so the page that renders next sees the new token, and sends a signed-out visitor of a protected path to `signInPath`. */
    proxy: async (request: NextRequest): Promise<NextResponse> => {
      const access = request.cookies.get(ACCESS_COOKIE)?.value;
      const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
      const claims = access ? await claimsOf(access).catch(signedOut) : null;
      const fresh = claims !== null && claims.exp - REFRESH_MARGIN_SECONDS > Date.now() / 1000;
      if (fresh || (claims && !refresh)) return NextResponse.next();
      let session: AppSession | null | undefined;
      if (refresh) {
        try {
          session = await renew(refresh);
        } catch {
          // A renewal that failed for now, like a timeout, keeps the cookies for the next request to try again.
          if (claims) return NextResponse.next();
        }
      }
      if (session) {
        request.cookies.set(ACCESS_COOKIE, session.access_token);
        request.cookies.set(REFRESH_COOKIE, session.refresh_token);
      } else if (session === null || access) {
        request.cookies.delete(ACCESS_COOKIE);
      }
      const { pathname, search } = request.nextUrl;
      const guarded = !session && protect.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
      const to = new URL(signInPath, request.url);
      to.searchParams.set("next", pathname + search);
      const response = guarded ? NextResponse.redirect(to) : NextResponse.next({ request: { headers: request.headers } });
      if (session) keep(response.cookies, session);
      else if (session === null) forget(response.cookies);
      return response;
    },
  };
}
