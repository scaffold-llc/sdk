// Writes src/generated from the platform repository's OpenAPI document and docs catalog, so it
// runs there, not in the public mirror: `npm run generate` in sdk/. CI fails when its output
// differs from what is committed.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString } from "openapi-typescript";
import { foldDocs } from "../../web/scripts/fold-api-docs.mjs";

const platform = new URL("../../", import.meta.url);
const generated = new URL("../src/generated/", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, platform), "utf8"));
const spec = read("crates/server/openapi.json");
const catalog = read("web/src/site/docs/catalog.json");
const HEADER = "// Generated from crates/server/openapi.json and web/src/site/docs/catalog.json by npm run generate. Do not edit.\n";
// The names src/index.ts exports itself, which no API type may take.
const RUNTIME_NAMES = new Set(["Scaffold", "ScaffoldError", "ScaffoldOptions", "List", "WriteOptions", "AppServerOptions", "ErrorCode", "API_VERSION", "SignatureError", "WebhookEvent", "CronRun", "RawBody", "VerifyWebhookOptions", "VerifyCronRunOptions", "AppUserOptions", "AccessTokenClaims", "VerifyAccessTokenOptions", "SubscribeOptions", "FileBody", "UploadFileOptions", "RequestOptions"]);
// The headers an app user route takes when the app's own server may call it for its users.
const APP_SECRET = "Scaffold-App-Secret";
const CLIENT_IP = "Scaffold-Client-Ip";
const takesHeader = (operation, name) => (operation.parameters ?? []).some((parameter) => parameter.in === "header" && parameter.name === name);
/** Whether the call acts as the app user whose access token it carries: `true`, or `"optional"` when its input may name the user another way. */
function asAppUser(operation) {
  const schemes = operation.security ?? [];
  if (!schemes.some((scheme) => "appUserAuth" in scheme)) return false;
  return schemes.some((scheme) => Object.keys(scheme).length === 0) ? "optional" : true;
}

// The reads that answer a bare array a page at a time: each input field that asks for the next
// page, and the field of the last item it takes. One with two reads on the way its input asks.
const MORE = {
  "credit.ledger_list": { before: "id" },
  "change.list": { before: "position", after: "position" },
  "trash.list": { before: "position" },
  "record.history": { before_version: "version" },
  "app_auth.sign_in_event_list": { before: "id" },
};
const PAGING_FIELD = /^(before|after|starting_after|cursor|offset)(_|$)/;

const write = (name, text) => writeFileSync(new URL(name, generated), foldDocs(HEADER + text));
const schemaAt = (ref) => spec.components.schemas[ref.split("/").pop()];
const resolved = (schema) => (schema?.$ref ? resolved(schemaAt(schema.$ref)) : schema);

/** Whether a body must be sent: it has required fields, or a shape this can't see through. */
function needsBody(schema) {
  if (schema.$ref) return needsBody(schemaAt(schema.$ref));
  if (schema.anyOf || schema.oneOf) return true;
  if (schema.allOf) return schema.allOf.some(needsBody);
  return (schema.required ?? []).length > 0;
}

const operations = new Map();
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(item)) {
    if (operation.operationId) operations.set(operation.operationId, { method: method.toUpperCase(), path, operation });
  }
}

/** One public command as a method: its route, input and answer types, and its doc line. */
function method(command) {
  const found = operations.get(command.name);
  if (!found) throw new Error(`${command.name} has no operation in openapi.json`);
  const { method, path, operation } = found;
  if (method !== command.method || path !== command.path) throw new Error(`${command.name} is ${command.method} ${command.path} in the catalog but ${method} ${path} in openapi.json`);
  const [, resource, action] = command.sdk.match(/^scaffold\.(\w+)\.(\w+)$/) ?? [];
  if (!resource) throw new Error(`${command.name} has the SDK name ${command.sdk}, not scaffold.<resource>.<action>`);

  const op = `operations["${command.name}"]`;
  const parameters = operation.parameters ?? [];
  const query = parameters.filter((parameter) => parameter.in === "query");
  const body = operation.requestBody;
  // A zip body is the one input field the path doesn't name, sent as raw bytes.
  const zip = body?.content["application/zip"] ? (command.fields ?? []).filter((field) => !parameters.some((parameter) => parameter.name === field.name)).map((field) => field.name) : undefined;
  if (zip && zip.length !== 1) throw new Error(`${command.name} takes a zip body but has ${zip.length} fields outside its path`);
  if (body && !zip && !body.content["application/json"]) throw new Error(`${command.name} takes a body that is neither JSON nor a zip`);
  if ((method === "GET" || method === "DELETE") && body) throw new Error(`${command.name} is a ${method} with a body`);
  if ((method === "POST" || method === "PATCH") && query.length) throw new Error(`${command.name} is a ${method} with query parameters`);

  const parts = [];
  if (parameters.some((parameter) => parameter.in === "path")) parts.push(`${op}["parameters"]["path"]`);
  if (query.length) parts.push(`NonNullable<${op}["parameters"]["query"]>`);
  if (zip) parts.push(`{ ${zip[0]}: Blob | ArrayBuffer | Uint8Array }`);
  else if (body) parts.push(`NonNullable<${op}["requestBody"]>["content"]["application/json"]`);
  const required = parameters.some((parameter) => parameter.in === "path" || parameter.required) || Boolean(body?.required && (zip || needsBody(body.content["application/json"].schema)));
  const input = parts.length ? parts.join(" & ") : "Record<string, never>";

  const [status, answered] = Object.entries(operation.responses).find(([code]) => code.startsWith("2")) ?? [];
  const json = answered?.content?.["application/json"]?.schema;
  // An unbuilt command documents no success, since it always answers 501.
  const answer = !answered ? "never" : !json ? "Blob" : `${op}["responses"][${status}]["content"]["application/json"]`;
  // Reads paged by `starting_after` and `limit` answer a page of `data` with its `next_cursor`.
  const fieldNames = (command.fields ?? []).map((field) => field.name);
  const list = Boolean(json) && command.read && fieldNames.includes("starting_after") && fieldNames.includes("limit");
  // Every other read that answers an array is walked item by item too, and page by page where MORE says how.
  const items = command.read && resolved(json)?.type === "array";
  const more = MORE[command.name];
  if (more) {
    const item = resolved(resolved(json)?.items);
    const gone = Object.entries(more).filter(([field, from]) => !items || !fieldNames.includes(field) || !item?.properties?.[from]);
    if (gone.length) throw new Error(`${command.name} no longer pages by ${gone.map(([field, from]) => `${field} from its last item's ${from}`).join(" or ")}`);
    delete MORE[command.name];
  } else if (items && fieldNames.some((name) => PAGING_FIELD.test(name))) {
    throw new Error(`${command.name} answers an array and takes ${fieldNames.filter((name) => PAGING_FIELD.test(name)).join(", ")}: say in MORE how its next page is asked for, or for await would stop at its first`);
  }
  const paging = `${list ? ", list: true" : ""}${items ? ", items: true" : ""}${more ? `, more: { ${Object.entries(more).map(([field, from]) => `${field}: "${from}"`).join(", ")} }` : ""}`;
  const idempotent = parameters.some((parameter) => parameter.in === "header" && parameter.name === "Idempotency-Key");
  const appServer = takesHeader(operation, APP_SECRET);
  const userToken = asAppUser(operation);
  const options = [idempotent ? "WriteOptions" : "RequestOptions", ...(takesHeader(operation, CLIENT_IP) ? ["AppServerOptions"] : []), ...(userToken === true ? ["AppUserOptions"] : userToken ? ["Partial<AppUserOptions>"] : [])];

  const unbuilt = command.implemented ? "" : " Not built yet, so it answers 501 `not_implemented`.";
  const doc = `${command.description}${unbuilt} \`${method} ${path}\``;
  if (doc.includes("*/")) throw new Error(`${command.name}'s description would end its doc comment`);
  // The user's access token is the one option a call cannot leave out, unless its input names the user.
  const args = `input${required ? "" : "?"}: ${input}, options${userToken === true ? "" : "?"}: ${options.join(" & ")}`;
  return {
    resource,
    action,
    route: `{ method: "${method}", path: "${path}"${paging}${zip ?`, zip: "${zip[0]}"` : ""}${idempotent ? ", idempotent: true" : ""}${appServer ? ", appServer: true" : ""}${userToken ? `, userToken: ${JSON.stringify(userToken)}` : ""} }`,
    signature: `    /** ${doc} */\n    ${action}(${args}): ${list ? `List<${answer}, ${answer}["data"][number]>` : items ? `List<${answer}, ${answer}[number]>` : `Promise<${answer}>`};`,
  };
}

/** Whether the app's own server calls `command` for its users: an app user route that takes the app's secret or a user's access token. A stream is not a call that answers once. */
function forAppServers(command) {
  if (command.audience !== "app_user") return false;
  const { operation } = operations.get(command.name) ?? {};
  if (!operation) return false;
  const stream = Object.values(operation.responses).some((response) => response.content?.["text/event-stream"]);
  return !stream && (takesHeader(operation, APP_SECRET) || asAppUser(operation));
}

const resources = new Map();
for (const command of catalog.commands.filter((command) => command.audience === "everyone" || forAppServers(command))) {
  const built = method(command);
  if (!resources.has(built.resource)) resources.set(built.resource, []);
  resources.get(built.resource).push(built);
}

if (Object.keys(MORE).length) throw new Error(`MORE names ${Object.keys(MORE).join(", ")}, which the SDK has no method for`);

const codes = [...new Set(catalog.errors.map((error) => error.type))];
write(
  "methods.ts",
  `import type { AppServerOptions, AppUserOptions, List, RequestOptions, Route, WriteOptions } from "../client.js";
import type { operations } from "./openapi.js";

/** Every \`code\` a failed call can answer with. */
export type ErrorCode = ${codes.map((code) => JSON.stringify(code)).join(" | ")};

/** Each public command's route, by resource and action. */
export const COMMANDS = {
${[...resources].map(([resource, methods]) => `  ${resource}: {\n${methods.map((built) => `    ${built.action}: ${built.route},`).join("\n")}\n  },`).join("\n")}
} as const satisfies Record<string, Record<string, Route>>;

/** The client's methods: \`scaffold.<resource>.<action>()\` for each public command. */
export interface Methods {
${[...resources].map(([resource, methods]) => `  ${resource}: {\n${methods.map((built) => built.signature).join("\n")}\n  };`).join("\n")}
}
`,
);

// The routes an app's pages call for its own users, bare or with a user's access token, which
// the React kit in src/react sends. A token of a workspace never reaches a browser, so these
// are the only ones a page can call.
const appUserRoutes = catalog.commands.filter((command) => command.audience === "app_user").map((command) => {
  if (!operations.has(command.name)) throw new Error(`${command.name} has no operation in openapi.json`);
  return `  "${command.name}": { method: "${command.method}", path: "${command.path}" },`;
});
write(
  "app_user.ts",
  `import type { Route } from "../client.js";

/** Each route an app's pages call for its own users, by command. */
export const APP_USER_ROUTES = {
${appUserRoutes.join("\n")}
} as const satisfies Record<string, Route>;
`,
);

// The skills that teach a coding assistant one task each, from scripts/skills. A skill writes a
// command as {{its.name}} and this names it from the catalog, so a skill cannot keep the name of
// a command that was renamed or removed: generating fails instead.
const skillsDir = new URL("./skills/", import.meta.url);
const byName = new Map(catalog.commands.map((command) => [command.name, command]));
const template = (file) => readFileSync(new URL(file, skillsDir), "utf8").replace(/\r\n/g, "\n");

/** A command as a skill names it: an SDK call, or its name with its MCP action and tool the first time. */
function named(skill, form, name, seen) {
  const command = byName.get(name);
  if (!command?.implemented) throw new Error(`The ${skill} skill names ${name}, which is not a built command`);
  if (form === "sdk") return `\`${command.sdk}()\``;
  if (!command.tool) throw new Error(`The ${skill} skill names ${name}, which no MCP tool has: write {{sdk:${name}}}`);
  const full = form === "full" || !seen.has(name);
  seen.add(name);
  return full ? `\`${name}\` (\`${command.action}\` in \`${command.tool}\`)` : `\`${name}\``;
}

const everySkill = template("_every-skill.md");
const skills = readdirSync(skillsDir)
  .filter((file) => !file.startsWith("_"))
  .sort()
  .map((file) => {
    const seen = new Set();
    const text = (template(file) + everySkill).replace(/\{\{(?:(full|sdk):)?([a-z_.]+)\}\}/g, (_, form, name) => named(file, form, name, seen));
    if (text.includes("{{")) throw new Error(`${file} has a {{ that names no command`);
    // Every assistant needs both fields. Cursor and VS Code need the name to be the folder's, in lowercase
    // with hyphens, and VS Code takes at most 64 characters of name and 1024 of description.
    const [, name, description] = text.match(/^---\nname: ([a-z0-9-]{1,64})\ndescription: (.{1,1024})\n---\n/) ?? [];
    if (`${name}.md` !== file) throw new Error(`${file} must open with its name, the file's own, and its description`);
    return { name, description, text };
  });
writeFileSync(
  new URL("skills.ts", generated),
  `// Generated from scripts/skills and web/src/site/docs/catalog.json by npm run generate. Do not edit.
/** A file that teaches a coding assistant one task on Scaffold: its SKILL.md, whole. */
export interface Skill {
  name: string;
  description: string;
  text: string;
}

export const SKILLS: readonly Skill[] = ${JSON.stringify(skills, null, 2)};
`,
);

const names = Object.keys(spec.components.schemas);
const taken = names.filter((name) => RUNTIME_NAMES.has(name) || !/^[A-Za-z_]\w*$/.test(name));
if (taken.length) throw new Error(`openapi.json schemas ${taken.join(", ")} can't be exported under their own names`);
write("types.ts", `import type { components } from "./openapi.js";\n\n${names.map((name) => `export type ${name} = components["schemas"]["${name}"];`).join("\n")}\n`);

// A field with a default may be left out of an input, which the generator otherwise requires.
write("openapi.ts", astToString(await openapiTS(spec, { defaultNonNullable: false })));
