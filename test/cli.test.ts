import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.js";
import { unzip } from "./unzip.js";

let sent: { call: string; body: unknown }[];
let answers: unknown[];
let lines: string[];
let dir: string;

const out = (line: string) => lines.push(line);
const failed = (status: number, type: string) => new Response(JSON.stringify({ error: { type, message: `${type} happened`, request_id: "err_1" } }), { status, headers: { "Content-Type": "application/json" } });

beforeEach(async () => {
  sent = [];
  answers = [];
  lines = [];
  dir = await mkdtemp(join(tmpdir(), "scaffold-cli-"));
  await writeFile(join(dir, "index.html"), "<h1>Pinecrest</h1>");
  vi.stubEnv("SCAFFOLD_TOKEN", "scf_live_a");
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    sent.push({ call: `${init.method} ${url.pathname}${url.search}`, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const answer = answers.shift() ?? {};
    return answer instanceof Response ? answer : Response.json(answer);
  });
  // The wait between two reads of a build's log.
  vi.stubGlobal("setTimeout", (resume: () => void) => resume());
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true });
});

test("deploy zips the folder, deploys the upload, follows the build to its live address and remembers the project for that folder", async () => {
  await writeFile(join(dir, ".env"), "STRIPE_KEY=sk_live");
  const built = [{ sha256: "ab12" }, { id: "dpl_1", status: "queued" }, { lines: [{ text: "Installing", error: false }], next: 1, done: false }, { lines: [{ text: "Built", error: false }], next: 2, done: true }, { id: "dpl_1", status: "live", url: "https://pinecrest.scaffold.host" }];
  answers.push(...built);
  expect(await run(["deploy", dir, "--project", "prj_1", "--release", "npm run migrate"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["PUT /v1/projects/prj_1/sources", "POST /v1/projects/prj_1/deploys", "GET /v1/deploys/dpl_1/logs?kind=build", "GET /v1/deploys/dpl_1/logs?kind=build&after=1", "GET /v1/deploys/dpl_1"]);
  expect([...unzip(sent[0]!.body as Uint8Array).keys()]).toEqual(["index.html"]);
  expect(sent[1]!.body).toEqual({ sha256: "ab12", release_command: "npm run migrate" });
  expect(lines).toEqual([expect.stringMatching(/^Uploading 1 files from .+, 0\.\d kB zipped$/), expect.stringContaining("Left out .env"), "Deploy dpl_1 is queued", "Installing", "Built", "Live at https://pinecrest.scaffold.host"]);

  sent = [];
  answers.push(...built);
  expect(await run(["deploy", dir], out)).toBe(0);
  expect(sent[0]!.call).toBe("PUT /v1/projects/prj_1/sources");
  expect(JSON.parse(await readFile(join(dir, ".scaffold/project.json"), "utf8"))).toEqual({ project_id: "prj_1" });
});

test("deploy --new makes the project in the token's only workspace once the folder zipped, then deploys to it and remembers it", async () => {
  answers.push([{ workspace: { id: "ws_1", name: "Pinecrest" } }], { id: "prj_9", name: "pinecrest-app" }, { sha256: "ab12" }, { id: "dpl_1", status: "queued" }, { lines: [], next: 0, done: true }, { id: "dpl_1", status: "live", url: "https://pinecrest-app.scaffold.host" });
  expect(await run(["deploy", dir, "--new", "pinecrest-app"], out)).toBe(0);

  expect(sent.slice(0, 3)).toEqual([
    { call: "GET /v1/workspaces", body: undefined },
    { call: "POST /v1/projects", body: { workspace_id: "ws_1", name: "pinecrest-app" } },
    { call: "PUT /v1/projects/prj_9/sources", body: expect.any(Uint8Array) },
  ]);
  expect(lines).toContain("Made project pinecrest-app, prj_9");
  expect(JSON.parse(await readFile(join(dir, ".scaffold/project.json"), "utf8"))).toEqual({ project_id: "prj_9" });

  sent = [];
  answers.push([{ workspace: { id: "ws_1", name: "Pinecrest" } }, { workspace: { id: "ws_2", name: "Side" } }]);
  expect(await run(["deploy", dir, "--new", "another"], out)).toBe(2);
  expect(lines.at(-1)).toContain("--workspace <id>, one of ws_1 (Pinecrest), ws_2 (Side)");
  expect(sent.map(({ call }) => call)).toEqual(["GET /v1/workspaces"]);
});

test("a deploy that fails exits 1 with its reason, and --json prints the deploy alone", async () => {
  const deploy = { id: "dpl_1", status: "failed", failure: "npm run build exited with 1", url: "https://pinecrest.scaffold.host" };
  answers.push({ sha256: "ab12" }, { id: "dpl_1", status: "queued" }, { lines: [{ text: "Installing", error: false }], next: 1, done: true }, deploy);
  expect(await run(["deploy", dir, "--project", "prj_1"], out)).toBe(1);
  expect(lines.at(-1)).toBe("Deploy dpl_1 is failed: npm run build exited with 1");

  lines = [];
  answers.push({ sha256: "ab12" }, { id: "dpl_1", status: "queued" }, { lines: [{ text: "Installing", error: false }], next: 1, done: true }, deploy);
  expect(await run(["deploy", dir, "--json"], out)).toBe(1);
  expect(lines.map((line) => JSON.parse(line))).toEqual([deploy]);
});

test("env set sets each var, holding the redeploy until the last", async () => {
  expect(await run(["env", "set", "STRIPE_KEY=sk_live", "PUBLIC_URL=https://a.example/?x=1", "--project", "prj_1", "--plain"], out)).toBe(0);
  expect(sent).toEqual([
    { call: "POST /v1/projects/prj_1/env", body: { name: "STRIPE_KEY", value: "sk_live", secret: false, deploy: false } },
    { call: "POST /v1/projects/prj_1/env", body: { name: "PUBLIC_URL", value: "https://a.example/?x=1", secret: false } },
  ]);
  expect(lines).toEqual(["Set STRIPE_KEY", "Set PUBLIC_URL"]);
});

test("env list shows a secret by name only, and env unset removes each var, holding the redeploy until the last", async () => {
  answers.push([
    { name: "DATABASE_URL", secret: true, provided_by: "scaffold" },
    { name: "STRIPE_KEY", secret: true, provided_by: "you" },
    { name: "PUBLIC_URL", secret: false, value: "https://a.example", provided_by: "you" },
  ]);
  expect(await run(["env", "list", "--project", "prj_1"], out)).toBe(0);
  expect(await run(["env", "unset", "STRIPE_KEY", "PUBLIC_URL", "--project", "prj_1"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["GET /v1/projects/prj_1/env", "DELETE /v1/projects/prj_1/env/STRIPE_KEY?deploy=false", "DELETE /v1/projects/prj_1/env/PUBLIC_URL"]);
  expect(lines).toEqual([
    "DATABASE_URL  secret  set by Scaffold",
    "STRIPE_KEY    secret",
    "PUBLIC_URL    =https://a.example",
    "Removed STRIPE_KEY: set it again with scaffold env set",
    "Removed PUBLIC_URL: set it again with scaffold env set",
  ]);
});

test("logs reads the newest deploy's output, rollback puts a deploy back, and a refusal prints its type and exits 1", async () => {
  answers.push([{ id: "dpl_2" }, { id: "dpl_1" }], { lines: [{ at: "2026-11-29T01:00:00Z", text: "listening on 8080", error: false }], next: 1, done: false });
  expect(await run(["logs", "--project", "prj_1", "--range", "1h"], out)).toBe(0);
  answers.push({ id: "dpl_1", status: "live", url: "https://pinecrest.scaffold.host" });
  expect(await run(["rollback", "dpl_1", "--restore-database"], out)).toBe(0);
  expect(sent).toEqual([
    { call: "GET /v1/projects/prj_1/deploys", body: undefined },
    { call: "GET /v1/deploys/dpl_2/logs?kind=runtime&range=1h", body: undefined },
    { call: "POST /v1/deploys/dpl_1/rollback", body: { restore_database: true } },
  ]);
  expect(lines).toEqual(["2026-11-29T01:00:00Z listening on 8080", "Deploy dpl_1 is live at https://pinecrest.scaffold.host"]);

  lines = [];
  answers.push(failed(402, "plan_required"));
  expect(await run(["rollback", "dpl_1"], out)).toBe(1);
  expect(lines).toEqual(["plan_required: plan_required happened (err_1)"]);
});

test("logs --search and --errors keep the matching lines, and say so when none match", async () => {
  answers.push([{ id: "dpl_2" }], { lines: [{ at: "2026-11-29T01:00:00Z", text: "Payment failed: card declined", error: true }], next: 1, done: false }, { lines: [], next: 1, done: false });
  expect(await run(["logs", "--project", "prj_1", "--search", "payment failed", "--errors"], out)).toBe(0);
  expect(await run(["logs", "dpl_2", "--search", "timeout", "--range", "24h"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["GET /v1/projects/prj_1/deploys", "GET /v1/deploys/dpl_2/logs?kind=runtime&search=payment+failed&errors=true", "GET /v1/deploys/dpl_2/logs?kind=runtime&range=24h&search=timeout"]);
  expect(lines).toEqual(["2026-11-29T01:00:00Z Payment failed: card declined", 'No line holds "timeout" in the last 24h']);
});

test("logs --follow reads on from each page's next until the log ends, and takes no --json", async () => {
  answers.push({ lines: [{ at: "2026-11-29T01:00:00Z", text: "listening on 8080", error: false }], next: 7, done: false }, { lines: [], next: 7, done: false }, { lines: [{ at: "2026-11-29T01:00:05Z", text: "exited with 1", error: true }], next: 9, done: true });
  expect(await run(["logs", "dpl_2", "-f", "--errors"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["GET /v1/deploys/dpl_2/logs?kind=runtime&errors=true", "GET /v1/deploys/dpl_2/logs?kind=runtime&errors=true&after=7", "GET /v1/deploys/dpl_2/logs?kind=runtime&errors=true&after=7"]);
  expect(lines).toEqual(["2026-11-29T01:00:00Z listening on 8080", "2026-11-29T01:00:05Z exited with 1"]);
  expect(await run(["logs", "dpl_2", "--follow", "--json"], out)).toBe(2);
  expect(sent).toHaveLength(3);
});

test("domains add prints the DNS records to set, and domains check finds the domain by name and exits 1 until it is verified", async () => {
  const waiting = { id: "dom_1", domain: "shop.example.com", status: "waiting", problem: "No TXT record at _scaffold.shop yet: set it to sc-verify-1.", records: [{ type: "CNAME", name: "shop", value: "pinecrest.scaffold.host" }, { type: "TXT", name: "_scaffold.shop", value: "sc-verify-1" }] };
  answers.push(waiting, [waiting], waiting, [waiting], { ...waiting, status: "verified", problem: null });
  expect(await run(["domains", "add", "shop.example.com", "--project", "prj_1"], out)).toBe(0);
  expect(await run(["domains", "check", "Shop.example.com", "--project", "prj_1"], out)).toBe(1);
  expect(await run(["domains", "check", "shop.example.com", "--project", "prj_1"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["POST /v1/projects/prj_1/domains", "GET /v1/projects/prj_1/domains", "POST /v1/domains/dom_1/check", "GET /v1/projects/prj_1/domains", "POST /v1/domains/dom_1/check"]);
  expect(sent[0]!.body).toEqual({ domain: "shop.example.com" });
  expect(lines).toEqual([
    "Added shop.example.com. Set these DNS records where its DNS is hosted, then run scaffold domains check shop.example.com",
    "  CNAME  shop  pinecrest.scaffold.host",
    "  TXT    _scaffold.shop  sc-verify-1",
    "shop.example.com is waiting: No TXT record at _scaffold.shop yet: set it to sc-verify-1.",
    "shop.example.com is verified and serves the live deploy",
  ]);
});

test("sql asks the project's database the query and prints its rows as a table, saying when it answers more", async () => {
  answers.push({ project_id: "prj_1", columns: ["id", "email"], rows: [["1", "ada@pinecrest.dev"], ["22", null]], has_more: true });
  expect(await run(["sql", "select id, email from users", "--project", "prj_1"], out)).toBe(0);

  expect(sent).toEqual([{ call: "POST /v1/projects/prj_1/database/query", body: { sql: "select id, email from users" } }]);
  expect(lines).toEqual(["id  email", "--  -----------------", "1   ada@pinecrest.dev", "22  null", "The first 2 rows: the query answers more, so narrow it with WHERE or read on with OFFSET"]);
});

test("status prints each deploy on the host and the last 24 hours, and exits 1 while an outage goes on", async () => {
  const project = { id: "prj_1", name: "pinecrest", hostname: "pinecrest.scaffold.host" };
  const status = { project_id: "prj_1", suspended: false, deploys: [{ deploy_id: "dpl_2", live: true, state: "awake", ready: true, wakes: 3, sleeps: 1, oom_kills: 0 }, { deploy_id: "dpl_1", live: false, state: "asleep", ready: false, wakes: 0, sleeps: 2, oom_kills: 1 }] };
  const health = { project_id: "prj_1", requests: 1500, requests_day_before: 1200, errors: 1, unavailable: 0, p95_ms: 250, down_secs: 0, hours: [] };
  answers.push(project, status, health, project, status, { ...health, down_secs: 750, last_outage: { started_at: "2026-11-29T10:50:00Z", down_secs: 750, ongoing: true } });
  expect(await run(["status", "--project", "prj_1"], out)).toBe(0);
  expect(await run(["status", "--project", "prj_1"], out)).toBe(1);

  expect(sent.slice(0, 3).map(({ call }) => call)).toEqual(["GET /v1/projects/prj_1", "GET /v1/projects/prj_1/status", "GET /v1/projects/prj_1/health"]);
  const deploys = ["pinecrest  https://pinecrest.scaffold.host", "Live deploy dpl_2: awake and answering. 3 wakes, 1 sleep, 0 OOM kills", "Deploy dpl_1: asleep until the next visit. 0 wakes, 2 sleeps, 1 OOM kill"];
  expect(lines).toEqual([
    ...deploys,
    "Last 24 hours: 1500 requests, up 25% on the day before. 1 error, 0 unanswered. p95 250 ms. Down 0 s",
    ...deploys,
    "Last 24 hours: 1500 requests, up 25% on the day before. 1 error, 0 unanswered. p95 250 ms. Down 12 min",
    "Down since 2026-11-29T10:50:00Z: no request was answered since. scaffold logs --errors shows why",
  ]);
});

test("check prints each launch check with its next command, and exits 1 until none fails", async () => {
  const domains = { name: "domains", status: "failed", detail: "No custom domain points at the app.", command: "domain.add" };
  const signIn = { name: "sign_in", status: "not_set_up", detail: "App auth sends no sign-in email yet.", command: "app_auth.settings_update" };
  const deploy = { name: "deploy", status: "passed", detail: "Deploy dpl_1 is live.", command: null };
  answers.push({ project_id: "prj_1", ready: false, checks: [deploy, domains, signIn] }, { project_id: "prj_1", ready: true, checks: [deploy, { ...domains, status: "passed", command: null }] });
  expect(await run(["check", "--project", "prj_1"], out)).toBe(1);
  expect(await run(["check", "--project", "prj_1"], out)).toBe(0);

  expect(sent.map(({ call }) => call)).toEqual(["GET /v1/projects/prj_1/launch-check", "GET /v1/projects/prj_1/launch-check"]);
  expect(lines).toEqual([
    "passed      deploy   Deploy dpl_1 is live.",
    "failed      domains  No custom domain points at the app. Next: domain.add",
    "not set up  sign in  App auth sends no sign-in email yet. Next: app_auth.settings_update",
    "Not ready: run each failed check's next command, then check again",
    "passed      deploy   Deploy dpl_1 is live.",
    "passed      domains  No custom domain points at the app.",
    "Ready to launch: no check failed",
  ]);
});

test("a command line it cannot read prints the usage and exits 2, before calling anything", async () => {
  for (const args of [[], ["ship"], ["deploy", "--force"], ["env", "set", "NOVALUE"], ["rollback"], ["deploys"]]) {
    lines = [];
    expect(await run(args, out), args.join(" ")).toBe(2);
    expect(lines.join("\n")).toMatch(/scaffold deploy|--project|NAME=value|scaffold deploys/);
  }
  expect(sent).toEqual([]);
});

test("skills writes each skill where the assistant named reads them, without a token or a call", async () => {
  vi.unstubAllEnvs();
  expect(await run(["skills", "claude", dir], out)).toBe(0);
  const deploy = await readFile(join(dir, ".claude/skills/scaffold-deploy/SKILL.md"), "utf8");
  // An assistant loads a skill by the name its file opens with, which must be its folder's.
  expect(deploy).toMatch(/^---\nname: scaffold-deploy\ndescription: .+\n---\n/);
  expect(deploy).toContain("`deploy.create` (`deploy_create` in `project_write`)");
  expect(lines.filter((line) => line.startsWith("Wrote ")).length).toBeGreaterThan(3);

  expect(await run(["skills", "copilot", dir], out)).toBe(0);
  expect(await readFile(join(dir, ".github/skills/scaffold-fix-deploy/SKILL.md"), "utf8")).toContain("name: scaffold-fix-deploy");
  expect(sent).toEqual([]);

  lines = [];
  expect(await run(["skills", "notepad", dir], out)).toBe(2);
  expect(lines).toEqual([expect.stringContaining("scaffold skills claude, scaffold skills codex")]);
});
