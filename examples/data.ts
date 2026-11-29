import { Scaffold, SignatureError, verifyAccessToken, type AccessTokenClaims } from "@scaffold-llc/sdk";

// The server half of <FileUpload /> and <LiveList /> from @scaffold-llc/sdk/react, for any
// server that hands you a Request: Next.js, Hono, Bun, Deno.

// A token from Settings, then Apps and tokens, set as a variable of the project. Scaffold keeps
// the names that start with SCAFFOLD_ for itself, so it has a name of yours.
const scaffold = new Scaffold({ token: process.env.WORKSPACE_TOKEN });
// Every deployed app gets its project's id.
const project_id = process.env.SCAFFOLD_PROJECT_ID!;
const MAX_BYTES = 5 * 1024 * 1024;

/** A failure the component shows the person as written. */
const refusal = (status: number, message: string) => Response.json({ error: { message } }, { status });

/** Who a component's request is from: it carries the signed-in user's access token. */
async function userOf(request: Request): Promise<AccessTokenClaims | undefined> {
  try {
    return await verifyAccessToken(request.headers.get("authorization"));
  } catch (error) {
    if (error instanceof SignatureError) return undefined;
    throw error;
  }
}

// POST /api/upload-url answers a URL the page sends one file to. `size` and `content_type` are
// the page's word, good for a kind refusal: the URL itself takes any file of up to 50 MB.
export async function uploadUrl(request: Request): Promise<Response> {
  const user = await userOf(request);
  if (!user) return refusal(401, "Sign in to upload a file.");
  const { name, content_type, size } = (await request.json()) as { name?: string; content_type?: string; size?: number };
  if (!name || !content_type?.startsWith("image/")) return refusal(400, "Only images can be uploaded.");
  if (typeof size !== "number" || size > MAX_BYTES) return refusal(400, "An image can be up to 5 MB.");
  // A name takes letters, digits and . _ - / and a file is never replaced, so each upload gets
  // a name of its own, under its user. Save it with your rows from onUpload's `stored.name`.
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.{2,}/g, ".");
  const { url } = await scaffold.storage.upload_sign({ project_id, name: `uploads/${user.sub}/${crypto.randomUUID()}-${safe}` });
  return Response.json({ url });
}

// GET /api/notes answers the rows <LiveList endpoint="/api/notes" channel="notes" /> shows.
// `notesOf` reads them from your database, which the app reaches through DATABASE_URL.
export async function notes(request: Request, notesOf: (userId: string) => Promise<unknown[]>): Promise<Response> {
  const user = await userOf(request);
  if (!user) return refusal(401, "Sign in to see your notes.");
  return Response.json({ data: await notesOf(user.sub) });
}

// After a write to your database: every open list on the channel loads again. Any signed-in
// user can follow any channel, so the message says that something changed and never what.
export const changed = (channel: string) => scaffold.realtime.publish({ project_id, channel, data: { changed: true } });
