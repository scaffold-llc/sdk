import { Scaffold, ScaffoldError } from "./client.js";
import { node, zipFolder, type NodeFs } from "./folder.js";
import { SKILLS } from "./generated/skills.js";

interface NodeUtil {
  parseArgs(config: { args: string[]; options: Record<string, { type: "string" | "boolean"; short?: string }>; allowPositionals: true }): { values: Record<string, string | boolean | undefined>; positionals: string[] };
}

const USAGE = `Deploy to Scaffold from the terminal. Reads SCAFFOLD_TOKEN, a token from Settings, then Apps and tokens.

  scaffold deploy [folder]          Zip the folder, upload it, deploy it and follow the build to its live address
  scaffold deploys                  List the project's deploys, newest first
  scaffold status                   Show whether the app is up and how its last 24 hours went. Exits 1 while it is down
  scaffold logs [deploy_id]         Print the app's output, or the build's steps with --build
  scaffold rollback <deploy_id>     Put an earlier deploy back live
  scaffold sql "<select>"           Ask the app's database one read-only SELECT and print up to 200 rows
  scaffold check                    Run the launch check: what still stands between the app and real users. Exits 1 while a check fails
  scaffold env list                 List the env vars, a secret by name only
  scaffold env set NAME=value ...   Set env vars, redeploying a live app once
  scaffold env unset NAME ...       Remove env vars for good, redeploying a live app once
  scaffold domains                  List the app's custom domains, with where each stands
  scaffold domains add <domain>     Add a custom domain and print the DNS records to set
  scaffold domains check <domain>   Check its DNS now. Exits 1 until it is verified
  scaffold domains remove <domain>  Stop serving the app there
  scaffold projects                 List the projects the token can see, with their ids
  scaffold skills <assistant>       Write the skills that teach claude, codex, copilot, cursor or devin to deploy, debug and launch here. Needs no token

  --project <id>       The project. deploy remembers it in the folder's .scaffold/project.json for later commands there
  --new <name>         deploy: make a project with this name first, in place of --project
  --workspace <id>     deploy --new: the workspace to make it in, when the token sees several
  --release <command>  deploy: run this before the deploy goes live, like "npx prisma migrate deploy"
  --build              logs: the build's steps instead of the app's output
  --range <range>      logs: only the last 15m, 1h, 24h or 7d
  --search <text>      logs: only the lines that hold this text, ignoring case
  --errors             logs: only the lines marked as an error
  --follow, -f         logs: keep printing new lines as they come, until Ctrl+C or the log ends
  --restore-database   rollback: put the database back too
  --plain              env set: not a secret, so env.list shows the value
  --no-deploy          env set and unset: leave the change for the next deploy
  --json               Print the command's answer as JSON and nothing else`;

const OPTIONS = {
  project: { type: "string" },
  new: { type: "string" },
  workspace: { type: "string" },
  release: { type: "string" },
  range: { type: "string" },
  search: { type: "string" },
  build: { type: "boolean" },
  errors: { type: "boolean" },
  follow: { type: "boolean", short: "f" },
  "restore-database": { type: "boolean" },
  plain: { type: "boolean" },
  "no-deploy": { type: "boolean" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

const projectFile = (folder: string) => `${folder}/.scaffold/project.json`;

/** Where each assistant reads a project's skills from, as its own docs said on 2026-11-29. */
const SKILL_FOLDERS: Record<string, string> = { claude: ".claude/skills", codex: ".agents/skills", copilot: ".github/skills", cursor: ".agents/skills", devin: ".agents/skills" };

/** The project `--project` names, or the one a deploy from `folder` remembered. */
async function projectOf(named: string | boolean | undefined, folder: string): Promise<string> {
  if (typeof named === "string") return named;
  const { readFile } = await node<NodeFs>("node:fs/promises");
  try {
    return (JSON.parse(new TextDecoder().decode(await readFile(projectFile(folder)))) as { project_id: string }).project_id;
  } catch {
    throw new TypeError("Say which project with --project <id>, which `scaffold projects` lists. `scaffold deploy` then remembers it for its folder.");
  }
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const duration = (secs: number) => (secs < 60 ? `${secs} s` : secs < 3600 ? `${Math.floor(secs / 60)} min` : `${Math.floor(secs / 3600)} h ${Math.floor((secs % 3600) / 60)} min`);

/**
 * Runs one `scaffold` command, writing each line through `out`. Answers the exit code: 0 when it did what was asked, 1 when Scaffold, the deploy or a launch check failed or the app is down, 2 when the command line is wrong.
 */
export async function run(args: string[], out: (line: string) => void): Promise<number> {
  const { parseArgs } = await node<NodeUtil>("node:util");
  let values: Record<string, string | boolean | undefined>;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true }));
  } catch (error) {
    out(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const [command, ...rest] = positionals;
  const json = values.json === true;
  const say = (line: string) => {
    if (!json) out(line);
  };
  const scaffold = new Scaffold();

  /** A new project named `name`, in the workspace `--workspace` names or the token's only one. */
  async function newProject(name: string): Promise<string> {
    let workspace_id = values.workspace;
    if (typeof workspace_id !== "string") {
      const workspaces = await scaffold.workspace.list();
      if (workspaces.length !== 1) throw new TypeError(`The token sees ${workspaces.length} workspaces: say which with --workspace <id>, one of ${workspaces.map(({ workspace }) => `${workspace.id} (${workspace.name})`).join(", ")}`);
      workspace_id = workspaces[0]!.workspace.id;
    }
    const project = await scaffold.project.create({ workspace_id, name });
    say(`Made project ${project.name}, ${project.id}`);
    return project.id;
  }

  /** Each command's answer, and whether it did what was asked. */
  const commands: Record<string, () => Promise<[answer: unknown, done: boolean]>> = {
    async deploy() {
      const folder = rest[0] ?? ".";
      if (values.new !== undefined && values.project !== undefined) throw new TypeError("Deploy to --project or make one with --new, not both");
      const remembered = typeof values.new === "string" ? undefined : await projectOf(values.project, folder);
      const { archive, files, leftOut } = await zipFolder(folder);
      // Made only once the folder zipped, so a wrong folder leaves no empty project behind.
      const project_id = remembered ?? (await newProject(values.new as string));
      say(`Uploading ${files.length} files from ${folder}, ${size(archive.length)} zipped`);
      if (leftOut.length) say(`Left out ${leftOut.join(", ")}: set those values with scaffold env set`);
      const upload = await scaffold.source.upload({ project_id, archive });
      const { mkdir, writeFile } = await node<NodeFs>("node:fs/promises");
      await mkdir(`${folder}/.scaffold`, { recursive: true });
      await writeFile(projectFile(folder), `${JSON.stringify({ project_id }, null, 2)}\n`);
      const deploy = await scaffold.deploy.create({ project_id, sha256: upload.sha256, release_command: typeof values.release === "string" ? values.release : undefined });
      say(`Deploy ${deploy.id} is ${deploy.status}`);
      let after: number | undefined;
      for (;;) {
        const page = await scaffold.deploy.logs({ deploy_id: deploy.id, kind: "build", after });
        for (const line of page.lines) say(line.text);
        if (page.done) break;
        after = page.next;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      const built = await scaffold.deploy.get({ deploy_id: deploy.id });
      say(built.status === "live" ? `Live at ${built.url}` : `Deploy ${built.id} is ${built.status}: ${built.failure ?? "it gave no reason"}`);
      return [built, built.status === "live"];
    },
    async deploys() {
      const deploys = await scaffold.deploy.list({ project_id: await projectOf(values.project, ".") });
      for (const deploy of deploys) say(`${deploy.id}  ${deploy.status.padEnd(11)}  ${deploy.created_at}  ${deploy.url}`);
      return [deploys, true];
    },
    async status() {
      const project_id = await projectOf(values.project, ".");
      const project = await scaffold.project.get({ project_id });
      const status = await scaffold.project.status_get({ project_id });
      const health = await scaffold.project.health_get({ project_id });
      say(`${project.name}  https://${project.hostname}`);
      if (status.suspended) say("Suspended: the host runs none of its deploys");
      if (project.maintenance_since) say(`Visitors see the maintenance page, since ${project.maintenance_since}`);
      if (project.alert_firing_since) say(`An alert fires, since ${project.alert_firing_since}`);
      for (const deploy of status.deploys) {
        const state = deploy.state === "awake" ? (deploy.ready ? "awake and answering" : "awake, not accepting connections") : deploy.state === "asleep" ? "asleep until the next visit" : deploy.state;
        say(`${deploy.live ? "Live deploy" : "Deploy"} ${deploy.deploy_id}: ${state}. ${count(deploy.wakes, "wake")}, ${count(deploy.sleeps, "sleep")}, ${count(deploy.oom_kills, "OOM kill")}${deploy.last_error ? `. ${deploy.last_error}` : ""}`);
      }
      const before = health.requests_day_before;
      const change = before === 0 ? "none the day before" : `${health.requests >= before ? "up" : "down"} ${Math.round((Math.abs(health.requests - before) / before) * 100)}% on the day before`;
      const p95 = health.p95_ms == null ? "" : `. p95 ${health.p95_ms < 1000 ? `${health.p95_ms} ms` : `${health.p95_ms / 1000} s`}`;
      say(`Last 24 hours: ${count(health.requests, "request")}, ${change}. ${count(health.errors, "error")}, ${health.unavailable} unanswered${p95}. Down ${duration(health.down_secs)}`);
      const outage = health.last_outage;
      if (outage?.ongoing) say(`Down since ${outage.started_at}: no request was answered since. scaffold logs --errors shows why`);
      else if (outage) say(`Last outage: ${duration(outage.down_secs)} from ${outage.started_at}`);
      const live = status.deploys.some((deploy) => deploy.live);
      if (!live) say("No live deploy: run scaffold deploy");
      return [{ project, status, health }, live && !status.suspended && !outage?.ongoing];
    },
    async check() {
      const answer = await scaffold.project.launch_check({ project_id: await projectOf(values.project, ".") });
      const named = answer.checks.map((check) => ({ ...check, name: check.name.replaceAll("_", " "), status: check.status.replaceAll("_", " ") }));
      const width = Math.max(0, ...named.map(({ name }) => name.length));
      for (const check of named) say(`${check.status.padEnd(10)}  ${check.name.padEnd(width)}  ${check.detail}${check.command ? ` Next: ${check.command}` : ""}`);
      say(answer.ready ? "Ready to launch: no check failed" : "Not ready: run each failed check's next command, then check again");
      return [answer, answer.ready];
    },
    async logs() {
      const deploy_id = rest[0] ?? (await scaffold.deploy.list({ project_id: await projectOf(values.project, ".") }))[0]?.id;
      if (!deploy_id) throw new TypeError("The project has no deploy yet: run `scaffold deploy`");
      const search = typeof values.search === "string" ? values.search : undefined;
      const errors = values.errors === true ? true : undefined;
      const follow = values.follow === true;
      if (follow && json) throw new TypeError("logs --follow prints each line as it comes, so it takes no --json");
      const kind = values.build ? "build" : "runtime";
      const range = values.range as "15m" | "1h" | "24h" | "7d" | undefined;
      let page = await scaffold.deploy.logs({ deploy_id, kind, range, search, errors });
      for (const line of page.lines) say(line.at ? `${line.at} ${line.text}` : line.text);
      while (follow && !page.done) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        page = await scaffold.deploy.logs({ deploy_id, kind, range, search, errors, after: page.next });
        for (const line of page.lines) say(line.at ? `${line.at} ${line.text}` : line.text);
      }
      if (!follow && page.lines.length === 0 && (search !== undefined || errors)) say(`No ${errors ? "error " : ""}line${search === undefined ? "" : ` holds "${search}"`}${values.range ? ` in the last ${values.range}` : ""}`);
      return [page, true];
    },
    async sql() {
      const sql = rest.join(" ");
      if (!sql.trim()) throw new TypeError('Give the query in quotes, like scaffold sql "select * from users limit 10"');
      const answer = await scaffold.app_db.query({ project_id: await projectOf(values.project, "."), sql });
      const table = [answer.columns, ...answer.rows.map((row) => row.map((value) => (value ?? "null").replaceAll("\n", "\\n")))];
      const widths = answer.columns.map((_, column) => Math.max(...table.map((row) => row[column]!.length)));
      for (const [index, row] of table.entries()) {
        say(row.map((value, column) => value.padEnd(widths[column]!)).join("  ").trimEnd());
        if (index === 0) say(widths.map((width) => "-".repeat(width)).join("  "));
      }
      const count = `${answer.rows.length} ${answer.rows.length === 1 ? "row" : "rows"}`;
      say(answer.has_more ? `The first ${count}: the query answers more, so narrow it with WHERE or read on with OFFSET` : count);
      return [answer, true];
    },
    async rollback() {
      if (!rest[0]) throw new TypeError("Say which deploy to put back live: `scaffold deploys` lists them");
      const deploy = await scaffold.deploy.rollback({ deploy_id: rest[0], restore_database: values["restore-database"] === true ? true : undefined });
      say(`Deploy ${deploy.id} is ${deploy.status} at ${deploy.url}`);
      return [deploy, true];
    },
    async env() {
      const [action, ...args] = rest;
      if (action === "list") {
        const vars = await scaffold.env.list({ project_id: await projectOf(values.project, ".") });
        const width = Math.max(0, ...vars.map(({ name }) => name.length));
        for (const variable of vars) say(`${variable.name.padEnd(width)}  ${variable.secret ? "secret" : `=${variable.value ?? ""}`}${variable.provided_by === "scaffold" ? "  set by Scaffold" : ""}`);
        return [vars, true];
      }
      const pairs = args.map((pair) => [pair.slice(0, Math.max(pair.indexOf("="), 0)), pair.slice(pair.indexOf("=") + 1)] as const);
      const names = action === "set" ? pairs.map(([name]) => name) : args;
      if ((action !== "set" && action !== "unset") || names.length === 0 || names.some((name) => !name)) throw new TypeError("Set env vars as `scaffold env set NAME=value` or remove them as `scaffold env unset NAME`, one or several, or list them with `scaffold env list`");
      const project_id = await projectOf(values.project, ".");
      const answers = [];
      for (const [index, name] of names.entries()) {
        // Every var but the last waits for the next deploy, so a live app redeploys once.
        const deploy = index < names.length - 1 || values["no-deploy"] === true ? false : undefined;
        if (action === "set") {
          answers.push(await scaffold.env.set({ project_id, name, value: pairs[index]![1], secret: values.plain === true ? false : undefined, deploy }));
          say(`Set ${name}`);
        } else {
          answers.push(await scaffold.env.delete({ project_id, name, deploy }));
          say(`Removed ${name}: set it again with scaffold env set`);
        }
      }
      return [answers, true];
    },
    async domains() {
      const [action, name] = rest;
      const project_id = await projectOf(values.project, ".");
      if (action === undefined) {
        const domains = await scaffold.domain.list({ project_id });
        for (const domain of domains) say(`${domain.status.padEnd(8)}  ${domain.domain}${domain.problem ? `  ${domain.problem}` : ""}`);
        if (domains.length === 0) say("No custom domain yet: add one with scaffold domains add <domain>");
        return [domains, true];
      }
      if (!["add", "check", "remove"].includes(action) || !name) throw new TypeError("Add a custom domain as `scaffold domains add shop.example.com`, then check or remove it the same way. `scaffold domains` lists them");
      if (action === "add") {
        const domain = await scaffold.domain.add({ project_id, domain: name });
        say(`Added ${domain.domain}. Set these DNS records where its DNS is hosted, then run scaffold domains check ${domain.domain}`);
        for (const record of domain.records) say(`  ${record.type.padEnd(5)}  ${record.name}  ${record.value}`);
        return [domain, true];
      }
      const found = (await scaffold.domain.list({ project_id })).find(({ domain }) => domain === name.toLowerCase());
      if (!found) throw new TypeError(`The project has no custom domain ${name}: scaffold domains lists them`);
      if (action === "remove") {
        const removed = await scaffold.domain.remove({ domain_id: found.id });
        say(`Removed ${found.domain}: the app no longer answers there`);
        return [removed, true];
      }
      const domain = await scaffold.domain.check({ domain_id: found.id });
      say(domain.status === "verified" ? `${domain.domain} is verified and serves the live deploy` : `${domain.domain} is ${domain.status}: ${domain.problem ?? "its DNS records are not found yet"}`);
      return [domain, domain.status === "verified"];
    },
    async projects() {
      const projects = [];
      for (const { workspace } of await scaffold.workspace.list()) {
        for await (const project of scaffold.project.list({ workspace_id: workspace.id })) {
          projects.push(project);
          say(`${project.id}  ${project.name}  https://${project.hostname}`);
        }
      }
      return [projects, true];
    },
    async skills() {
      const assistant = rest[0] ?? "";
      if (!Object.hasOwn(SKILL_FOLDERS, assistant)) throw new TypeError(`Say which assistant the skills are for: scaffold skills ${Object.keys(SKILL_FOLDERS).join(", scaffold skills ")}`);
      const { mkdir, writeFile } = await node<NodeFs>("node:fs/promises");
      const written = [];
      for (const skill of SKILLS) {
        const folder = `${rest[1] ?? "."}/${SKILL_FOLDERS[assistant]}/${skill.name}`;
        await mkdir(folder, { recursive: true });
        await writeFile(`${folder}/SKILL.md`, skill.text);
        written.push(`${folder}/SKILL.md`);
        say(`Wrote ${folder}/SKILL.md`);
      }
      say("Your assistant reads them the next time it starts in this folder. Ask it to deploy, and it follows scaffold-deploy.");
      return [written, true];
    },
  };

  const chosen = command !== undefined && Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (values.help === true || !chosen) {
    out(USAGE);
    return values.help === true ? 0 : 2;
  }
  try {
    const [answer, done] = await chosen();
    if (json) out(JSON.stringify(answer, null, 2));
    return done ? 0 : 1;
  } catch (error) {
    if (error instanceof ScaffoldError) {
      const { type, message, param, requestId: request_id, doc } = error;
      out(json ? JSON.stringify({ error: { type, message, param, request_id, doc } }, null, 2) : `${type}: ${message}${request_id ? ` (${request_id})` : ""}`);
      return 1;
    }
    out(error instanceof Error ? error.message : String(error));
    return error instanceof TypeError ? 2 : 1;
  }
}
