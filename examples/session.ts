import { Scaffold, ScaffoldError, SignatureError, verifyAccessToken, type AppSession } from "@scaffold-llc/sdk";

// A deployed app gets SCAFFOLD_AUTH_SECRET and SCAFFOLD_PROJECT_ID, so this needs no token.
const scaffold = new Scaffold();
const project_id = process.env.SCAFFOLD_PROJECT_ID!;

/** The session as two cookies only the server reads. `__Host-` stops any other app replacing them. */
function sessionCookies(session: AppSession): string[] {
  const cookie = (name: string, value: string, maxAge: number) => `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
  return [cookie("access", session.access_token, session.expires_in), cookie("refresh", session.refresh_token, 60 * 60 * 24 * 30)];
}

const cookieOf = (request: Request, name: string) => new RegExp(`(?:^|; )__Host-${name}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1];

// POST /sign-in on any server that hands you a Request: Next.js, Hono, Bun, Deno.
export async function signIn(request: Request): Promise<Response> {
  const { email, password } = (await request.json()) as { email: string; password: string };
  // Scaffold's edge sets X-Forwarded-For to the visitor's address, so each user spends their own rate limits.
  const session = await scaffold.app_auth.sign_in({ project_id, email, password }, { clientIp: request.headers.get("x-forwarded-for") ?? undefined });
  // A user with two-factor on gets a challenge instead, which app_auth.sign_in_verify finishes with a code from their app.
  if ("challenge" in session) return Response.json({ challenge: session.challenge });
  const headers = new Headers({ Location: "/" });
  for (const cookie of sessionCookies(session)) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

/** Who a request is from, or undefined when it has to sign in. `setCookies` holds a refreshed session's cookies for the response. */
export async function currentUser(request: Request): Promise<{ id: string; email: string; setCookies: string[] } | undefined> {
  try {
    // No call to Scaffold: the project's public keys are read once and kept.
    const claims = await verifyAccessToken(cookieOf(request, "access"));
    return { id: claims.sub, email: claims.email, setCookies: [] };
  } catch (error) {
    if (!(error instanceof SignatureError)) throw error;
  }
  const refresh_token = cookieOf(request, "refresh");
  if (!refresh_token) return undefined;
  try {
    // The access token ran out: trade the refresh token, which works once, for a new pair.
    const session = await scaffold.app_auth.token_refresh({ project_id, refresh_token });
    return { id: session.user.id, email: session.user.email, setCookies: sessionCookies(session) };
  } catch (error) {
    // A refresh token that is used, expired or of an ended session is forbidden: sign in again.
    if (error instanceof ScaffoldError && error.type === "forbidden") return undefined;
    throw error;
  }
}

// POST /sign-out ends the session, so its refresh token stops working too.
export async function signOut(request: Request): Promise<Response> {
  // The refresh token ends its session also after the access token ran out. The cookies go either way.
  const refresh_token = cookieOf(request, "refresh");
  if (refresh_token) await scaffold.app_auth.sign_out({ project_id, refresh_token }).catch(() => undefined);
  const headers = new Headers({ Location: "/" });
  for (const name of ["access", "refresh"]) headers.append("Set-Cookie", `__Host-${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return new Response(null, { status: 303, headers });
}
