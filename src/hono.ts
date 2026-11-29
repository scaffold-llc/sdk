import type { MiddlewareHandler } from "hono";
import { checkUser, type AccessTokenClaims, type RequireUserOptions } from "./signatures.js";

/**
 * Hono middleware that lets a request through only with a valid access token of one of your app's users, sent as `Authorization: Bearer <token>`, as the React kit's `getToken` gives it. The token's claims are `c.var.user`, typed. Anyone else gets a 401 with `{ error: { type, message } }`, the body the React kit's buttons show, and with `role`, a signed-in user without that role gets a 403. Checking a request calls nothing, on Web Crypto, so it runs wherever Hono does.
 *
 * @example
 * const app = new Hono().use("/api/*", requireUser()).use("/api/admin/*", requireUser({ role: "admin" }));
 * app.get("/api/me", (c) => c.json({ email: c.var.user.email }));
 */
export function requireUser(options: RequireUserOptions = {}): MiddlewareHandler<{ Variables: { user: AccessTokenClaims } }> {
  return async (c, next) => {
    const checked = await checkUser(c.req.header("authorization"), options);
    if (!("user" in checked)) return c.json(checked.body, checked.status);
    c.set("user", checked.user);
    await next();
  };
}
