import { checkUser, type RequireUserOptions } from "./signatures.js";

/** What the middleware reads of Express's request and response, so it needs no Express types. */
interface Request {
  headers: { authorization?: string };
}
interface Response {
  locals: Record<string, unknown>;
  status(code: number): { json(body: unknown): unknown };
}

/**
 * Express middleware that lets a request through only with a valid access token of one of your app's users, sent as `Authorization: Bearer <token>`, as the React kit's `getToken` gives it. The token's claims go on `res.locals.user`. Anyone else gets a 401 with `{ error: { type, message } }`, the body the React kit's buttons show, and with `role`, a signed-in user without that role gets a 403. Checking a request calls nothing: the project's keys are read once and kept.
 *
 * @example
 * app.get("/api/notes", requireUser(), async (req, res) => {
 *   const user = res.locals.user as AccessTokenClaims;
 *   res.json(await notesOf(user.sub));
 * });
 * app.use("/api/admin", requireUser({ role: "admin" }));
 */
export function requireUser(options: RequireUserOptions = {}) {
  return async (req: Request, res: Response, next: (error?: unknown) => void): Promise<void> => {
    let checked: Awaited<ReturnType<typeof checkUser>>;
    try {
      checked = await checkUser(req.headers.authorization, options);
    } catch (error) {
      return next(error);
    }
    if (!("user" in checked)) {
      res.status(checked.status).json(checked.body);
      return;
    }
    res.locals.user = checked.user;
    next();
  };
}
