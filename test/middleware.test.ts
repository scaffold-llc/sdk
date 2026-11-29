import { Hono } from "hono";
import { afterEach, expect, test, vi } from "vitest";
import { requireUser as expressUser } from "../src/express.js";
import { requireUser as honoUser } from "../src/hono.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("requireUser lets an app user's valid token through with its claims, and answers anyone else 401 with Scaffold's error body, in Hono and Express", async () => {
  const authUrl = "https://scaffold.llc/v1/projects/prj_5/auth";
  const base64Url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");
  const project = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const { x, y } = await crypto.subtle.exportKey("jwk", project.publicKey);
  vi.stubGlobal("fetch", async () => Response.json({ keys: [{ kty: "EC", crv: "P-256", alg: "ES256", use: "sig", kid: "key_5", x, y }] }));
  const now = Math.floor(Date.now() / 1000);
  const message = `${base64Url(JSON.stringify({ typ: "JWT", alg: "ES256", kid: "key_5" }))}.${base64Url(JSON.stringify({ iss: authUrl, aud: "prj_5", sub: "usr_5", exp: now + 600, iat: now, jti: "j5", session_id: "ses_5", email: "lin@example.com", role: "authenticated" }))}`;
  const token = `${message}.${base64Url(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, project.privateKey, new TextEncoder().encode(message))))}`;

  const app = new Hono().use("/api/*", honoUser({ projectId: "prj_5" }));
  app.get("/api/me", (c) => c.json({ email: c.var.user.email }));
  app.get("/", (c) => c.text("public"));
  expect(await (await app.request("/api/me", { headers: { Authorization: `Bearer ${token}` } })).json()).toEqual({ email: "lin@example.com" });
  const refused = await app.request("/api/me", { headers: { Authorization: `Bearer ${token}x` } });
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({ error: { type: "unauthorized", message: "none of the project's keys signed this" } });
  expect((await app.request("/api/me")).status).toBe(401);
  expect(await (await app.request("/")).text()).toBe("public");

  const express = async (authorization?: string) => {
    const answer = { status: 200, body: undefined as unknown, next: [] as unknown[], locals: {} as Record<string, unknown> };
    const res = { locals: answer.locals, status: (code: number) => ((answer.status = code), { json: (body: unknown) => (answer.body = body) }) };
    await expressUser({ projectId: "prj_5" })({ headers: { authorization } }, res, (error?: unknown) => answer.next.push(error));
    return answer;
  };
  expect(await express(`Bearer ${token}`)).toMatchObject({ status: 200, next: [undefined], locals: { user: { sub: "usr_5", email: "lin@example.com" } } });
  expect(await express(undefined)).toMatchObject({ status: 401, next: [], body: { error: { type: "unauthorized" } } });

  // Keys that cannot be read are the app's error to handle, not a refused user.
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
  const other = await expressUser({ projectId: "prj_6" })({ headers: { authorization: `Bearer ${token}` } }, { locals: {}, status: () => ({ json: () => undefined }) }, (error?: unknown) => {
    throw error;
  }).catch((error: unknown) => error);
  expect(String(other)).toContain("could not read the project's keys");
});
