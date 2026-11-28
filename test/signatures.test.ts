import { afterEach, expect, test, vi } from "vitest";
import { SignatureError, verifyCronRun, verifyWebhook } from "../src/index.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("verifyWebhook answers the event of a body the platform signed, and refuses a changed body, another secret, a stale signature and no signature", async () => {
  // The platform signs this body at this time under whsec_test with this signature (crates/platform/src/webhooks.rs).
  const body = '{"id":"evt_01","type":"deploy.live"}';
  const header = "t=1700000000,v1=336736f1f917c4a7eff0a2188ac901b6c40c9b1a172837e09f3352f2d20acd30";
  vi.useFakeTimers({ now: 1_700_000_100_000 });

  await expect(verifyWebhook(body, header, "whsec_test")).resolves.toEqual({ id: "evt_01", type: "deploy.live" });
  await expect(verifyWebhook(new TextEncoder().encode(body), `t=1700000000,v1=${"00".repeat(32)},v1=336736f1f917c4a7eff0a2188ac901b6c40c9b1a172837e09f3352f2d20acd30`, "whsec_test")).resolves.toMatchObject({ id: "evt_01" });
  await expect(verifyWebhook(body.replace("live", "failed"), header, "whsec_test")).rejects.toThrow(SignatureError);
  await expect(verifyWebhook(body, header, "whsec_other")).rejects.toThrow(SignatureError);
  await expect(verifyWebhook(body, null, "whsec_test")).rejects.toThrow(SignatureError);

  vi.setSystemTime(1_700_000_301_000);
  await expect(verifyWebhook(body, header, "whsec_test")).rejects.toThrow(/300 seconds/);
  await expect(verifyWebhook(body, header, "whsec_test", { tolerance: 600 })).resolves.toMatchObject({ type: "deploy.live" });
});

test("verifyCronRun answers the run a project key signed for this path and body, and refuses another path, body, project or key, and an expired signature", async () => {
  const authUrl = "https://scaffold.llc/v1/projects/prj_1/auth";
  const appUrl = "https://pinecrest.scaffold.host";
  const base64Url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");
  const sha256 = async (text: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");

  const project = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const stranger = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const { x, y } = await crypto.subtle.exportKey("jwk", project.publicKey);
  let jwksReads = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    jwksReads++;
    expect(url).toBe(`${authUrl}/.well-known/jwks.json`);
    return Response.json({ keys: [{ kty: "EC", crv: "P-256", alg: "ES256", use: "sig", kid: "key_1", x, y }] });
  });

  const body = '{"cron_job_id":"crn_1","fire_id":"fir_1","scheduled_at":"2026-11-29T03:00:00Z"}';
  const now = Math.floor(Date.now() / 1000);
  const signed = async (claims: Record<string, unknown>, key = project.privateKey, header: Record<string, unknown> = { typ: "JWT", alg: "ES256", kid: "key_1" }) => {
    const message = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify({ iss: authUrl, aud: `${appUrl}/api/cron`, sub: "crn_1", jti: "fir_1", iat: now, exp: now + 300, body_sha256: await sha256(body), ...claims }))}`;
    return `${message}.${base64Url(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(message))))}`;
  };
  const verify = (signature: string, path = "/api/cron", sentBody = body) => verifyCronRun(sentBody, signature, path, { appUrl, authUrl });

  await expect(verify(await signed({}))).resolves.toEqual({ cron_job_id: "crn_1", fire_id: "fir_1", scheduled_at: "2026-11-29T03:00:00Z" });
  await expect(verify(await signed({}), "/api/other")).rejects.toThrow(SignatureError);
  await expect(verify(await signed({}), "/api/cron", body.replace("fir_1", "fir_2"))).rejects.toThrow(/another body/);
  await expect(verify(await signed({ iss: "https://scaffold.llc/v1/projects/prj_2/auth" }))).rejects.toThrow(/another project/);
  await expect(verify(await signed({ exp: now - 1 }))).rejects.toThrow(/expired/);
  await expect(verify(await signed({}, stranger.privateKey))).rejects.toThrow(/none of the project's keys/);
  await expect(verify(await signed({}, project.privateKey, { alg: "none", kid: "key_1" }))).rejects.toThrow(/ES256/);
  await expect(verify("")).rejects.toThrow(SignatureError);
  expect(jwksReads).toBe(1);
});
