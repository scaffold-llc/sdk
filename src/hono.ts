import type { MiddlewareHandler } from "hono";
import { SignatureError, verifyAccessToken, type AccessTokenClaims, type VerifyAccessTokenOptions } from "./signatures.js";

/**
 * Hono middleware that lets a request through only with a valid access token of one of your app's users, sent as `Authorization: Bearer <token>`, as the React kit's `getToken` gives it. The token's claims are `c.var.user`, typed. Anyone else gets a 401 with `{ error: { type, message } }`, the body the React kit's buttons show. Checking a request calls nothing, on Web Crypto, so it runs wherever Hono does.
 *
 * @example
 * const app = new Hono().use("/api/*", requireUser());
 * app.get("/api/me", (c) => c.json({ email: c.var.user.email }));
 */
export function requireUser(options: VerifyAccessTokenOptions = {}): MiddlewareHandler<{ Variables: { user: AccessTokenClaims } }> {
  return async (c, next) => {
    try {
      c.set("user", await verifyAccessToken(c.req.header("authorization"), options));
    } catch (error) {
      if (error instanceof SignatureError) return c.json({ error: { type: "unauthorized", message: error.message } }, 401);
      throw error;
    }
    await next();
  };
}
