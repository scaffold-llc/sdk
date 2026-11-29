import { NextRequest } from "next/server.js";
import { afterEach, expect, test, vi } from "vitest";
import { scaffoldAuth } from "../src/next.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the proxy renews an expiring session once for parallel requests and hands the page the new token, and sends a signed-out visitor of a protected path to sign in", async () => {
  const authUrl = "https://scaffold.llc/v1/projects/prj_9/auth";
  const base64Url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");
  const project = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const { x, y } = await crypto.subtle.exportKey("jwk", project.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const token = async (lifetime: number) => {
    const claims = { iss: authUrl, aud: "prj_9", sub: "usr_1", exp: now + lifetime, iat: now, jti: crypto.randomUUID(), session_id: "ses_1", email: "grace@example.com", role: "authenticated" };
    const message = `${base64Url(JSON.stringify({ typ: "JWT", alg: "ES256", kid: "key_9" }))}.${base64Url(JSON.stringify(claims))}`;
    return `${message}.${base64Url(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, project.privateKey, new TextEncoder().encode(message))))}`;
  };
  const expiring = await token(30);
  const renewed = await token(3600);
  const spent: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith("/.well-known/jwks.json")) return Response.json({ keys: [{ kty: "EC", crv: "P-256", alg: "ES256", use: "sig", kid: "key_9", x, y }] });
    const { refresh_token } = JSON.parse(String(init?.body)) as { refresh_token: string };
    if (spent.includes(refresh_token)) return Response.json({ error: { code: "unauthorized", message: "this session has ended" } }, { status: 401 });
    spent.push(refresh_token);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return Response.json({ access_token: renewed, token_type: "Bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "sar_new", session_id: "ses_1", user: { id: "usr_1" } });
  });
  const { proxy } = scaffoldAuth({ projectId: "prj_9", protect: ["/dashboard"] });
  const visit = (path: string, cookie?: string) => proxy(new NextRequest(`https://app.example${path}`, { headers: cookie ? { cookie } : {} }));

  const responses = await Promise.all([1, 2, 3].map(() => visit("/dashboard", `scaffold_access=${expiring}; scaffold_refresh=sar_old`)));
  // A request sent before the browser stored the new cookies shares the renewal instead of spending sar_old again.
  responses.push(await visit("/dashboard/billing", `scaffold_refresh=sar_old`));
  expect(spent).toEqual(["sar_old"]);
  for (const response of responses) {
    expect(response.headers.get("location")).toBeNull();
    expect(response.cookies.get("scaffold_access")).toMatchObject({ value: renewed, httpOnly: true, maxAge: 3600 });
    expect(response.cookies.get("scaffold_refresh")?.value).toBe("sar_new");
    expect(response.headers.get("x-middleware-request-cookie")).toContain(`scaffold_access=${renewed}`);
  }

  // A fresh session passes untouched, and a public page needs none.
  expect((await visit("/dashboard", `scaffold_access=${renewed}; scaffold_refresh=sar_new`)).headers.get("set-cookie")).toBeNull();
  expect((await visit("/pricing")).headers.get("location")).toBeNull();

  expect((await visit("/dashboard/team?tab=2")).headers.get("location")).toBe("https://app.example/sign-in?next=%2Fdashboard%2Fteam%3Ftab%3D2");
  // A session Scaffold ended loses its cookies.
  spent.push("sar_ended");
  const ended = await visit("/dashboard", `scaffold_access=${expiring}; scaffold_refresh=sar_ended`);
  expect(ended.headers.get("location")).toBe("https://app.example/sign-in?next=%2Fdashboard");
  expect(ended.cookies.get("scaffold_refresh")?.value).toBe("");
  expect(ended.cookies.get("scaffold_access")?.value).toBe("");
});
