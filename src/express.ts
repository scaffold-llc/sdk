import { SignatureError, verifyAccessToken, type VerifyAccessTokenOptions } from "./signatures.js";

/** What the middleware reads of Express's request and response, so it needs no Express types. */
interface Request {
  headers: { authorization?: string };
}
interface Response {
  locals: Record<string, unknown>;
  status(code: number): { json(body: unknown): unknown };
}

/**
 * Express middleware that lets a request through only with a valid access token of one of your app's users, sent as `Authorization: Bearer <token>`, as the React kit's `getToken` gives it. The token's claims go on `res.locals.user`. Anyone else gets a 401 with `{ error: { type, message } }`, the body the React kit's buttons show. Checking a request calls nothing: the project's keys are read once and kept.
 *
 * @example
 * app.get("/api/notes", requireUser(), async (req, res) => {
 *   const user = res.locals.user as AccessTokenClaims;
 *   res.json(await notesOf(user.sub));
 * });
 */
export function requireUser(options: VerifyAccessTokenOptions = {}) {
  return async (req: Request, res: Response, next: (error?: unknown) => void): Promise<void> => {
    try {
      res.locals.user = await verifyAccessToken(req.headers.authorization, options);
    } catch (error) {
      if (!(error instanceof SignatureError)) return next(error);
      res.status(401).json({ error: { type: "unauthorized", message: error.message } });
      return;
    }
    next();
  };
}
