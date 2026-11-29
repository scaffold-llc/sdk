# @scaffold-llc/sdk

The TypeScript SDK for [Scaffold](https://scaffold.llc). Every command your assistant can run over MCP is a typed method here and an HTTP route, generated from one command list. No runtime dependencies. It runs in Node 20 or later, Bun, Deno and edge runtimes like the one Next.js runs edge routes in, as it needs only `fetch` and Web Crypto. Reading a folder, for `source.upload({ dir })` and the CLI, needs Node, Bun or Deno.

To connect an assistant like Claude, ChatGPT, Cursor or VS Code instead, add the MCP server `https://scaffold.llc/mcp` and sign in when it asks, with no token. Each client's steps are at [scaffold.llc/docs/connect](https://scaffold.llc/docs/connect).

```bash
npm install @scaffold-llc/sdk
```

## Quickstart

About five minutes, from an empty folder to a task on your board and a new project with its first deploy. Deploys are built and open soon; until they do, the steps before the deploy work as written. Its app is a Node app, which needs the Paid plan. Free deploys static sites, up to 15 times in any 24 hours and for 120 build minutes a month: on Free, put an `index.html` in `app` in step 2 instead.

### 1. Create a token

In Scaffold, create a token with Write access under Settings, then Apps and tokens. It is shown once, so save it to your environment now, with your workspace id, which starts `ws_`, from Settings, then Workspace. The token acts as you in that workspace, so keep it on servers and in scripts, never in code a browser loads.

```bash
export SCAFFOLD_TOKEN=scf_live_...
export SCAFFOLD_WORKSPACE=ws_...
```

In PowerShell:

```powershell
$env:SCAFFOLD_TOKEN = "scf_live_..."
$env:SCAFFOLD_WORKSPACE = "ws_..."
```

### 2. Make the app

A deploy builds what the root of the app's folder holds, in this order: a Go app from `go.mod`, a Rust app from `Cargo.toml` and `Cargo.lock`, a Python app from `requirements.txt` or `pyproject.toml`, a Node app from `package.json` or a static site from `index.html`. [Deploy and host](https://scaffold.llc/docs/hosting#apps) says what each needs. An app goes live once it accepts connections on `PORT` within 30 seconds. In an empty folder, this makes a Node app in `app`, started by its `main` file:

```bash
mkdir app
echo '{ "main": "server.js" }' > app/package.json
echo 'require("node:http").createServer((req, res) => res.end("Pinecrest")).listen(process.env.PORT);' > app/server.js
```

In PowerShell:

```powershell
mkdir app
Set-Content app/package.json '{ "main": "server.js" }'
Set-Content app/server.js 'require("node:http").createServer((req, res) => res.end("Pinecrest")).listen(process.env.PORT);'
```

### 3. Write the script

In the same folder, run `npm install @scaffold-llc/sdk tsx`, where tsx runs TypeScript as it is, and save this as `ship.mts`:

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Scaffold } from "@scaffold-llc/sdk";

// Reads SCAFFOLD_TOKEN from the environment
const scaffold = new Scaffold();
const workspace_id = process.env.SCAFFOLD_WORKSPACE;
if (!workspace_id) throw new Error("Set SCAFFOLD_WORKSPACE to your workspace id, from Settings, then Workspace");

// Plan: put the work on the board of the Tasks database every workspace starts with. Within
// 24 hours, the key makes a second run answer the same task instead of adding another.
const task = await scaffold.task.create(
  { workspace_id, title: "Ship the booking page", status: "doing", labels: ["launch"] },
  { idempotencyKey: `quickstart-task-${workspace_id}` },
);
console.log(`Task ${task.key} is on the board`);

// Project: create the project the work ships in
const project = await scaffold.project.create({
  workspace_id,
  name: "pinecrest-web",
});
console.log(`Project ${project.slug} is ready at ${project.hostname}`);

// Deploy: upload the app folder's files and deploy them
await scaffold.source.upload({ project_id: project.id, dir: "app" });
const deploy = await scaffold.deploy.create({ project_id: project.id });

// Logs: print the build's steps until it is live or failed
let after: number | undefined;
for (;;) {
  const page = await scaffold.deploy.logs({ deploy_id: deploy.id, kind: "build", after });
  for (const line of page.lines) console.log(line.text);
  if (page.done) break;
  after = page.next;
  await sleep(1000);
}
const built = await scaffold.deploy.get({ deploy_id: deploy.id });
if (built.status !== "live") throw new Error(`Deploy ${built.id} failed: ${built.failure}`);
console.log(`Deploy ${built.id} is live at ${built.url}`);

// Hand off: move the task to review
await scaffold.task.move({ task_id: task.id, column: "review" });
console.log("The task is in review");
```

### 4. Run it

```bash
npx tsx ship.mts
```

You should see the task and the project, the build's steps, the deploy's address, and the task in review. In the console the project is live, the task is in review, and the activity rail shows each change as yours, with Undo.

Run it again within 24 hours and its idempotency keys answer the same board and task instead of adding more. A project's name must be new in its workspace, so change `pinecrest-web` before you run the file again.

## Deploy from the terminal

The package has a `scaffold` command, so a folder ships without a script. With `SCAFFOLD_TOKEN` set, in your app's folder:

```bash
npx @scaffold-llc/sdk deploy --new pinecrest   # makes the project pinecrest first
npx @scaffold-llc/sdk deploy --project prj_... # or deploys to one you have
```

It zips the folder, uploads it, deploys it and prints the build's steps until the app is live, then its address. It exits 0 only when the deploy went live, so a CI step fails when the build does. `--new` makes the project in the token's workspace, or in the one `--workspace <id>` names when the token sees several. `deploy` takes a folder, the current one by default, and remembers the project in that folder's `.scaffold/project.json`, so later commands there need no `--project`:

```bash
npx @scaffold-llc/sdk projects   # the projects the token can see, with their ids
npx @scaffold-llc/sdk logs       # the app's output, or the build's steps with --build
npx @scaffold-llc/sdk logs --search "payment failed" --errors --range 24h
npx @scaffold-llc/sdk logs -f    # keep printing new lines as the app writes them
npx @scaffold-llc/sdk sql "select id, email from users order by id desc limit 20"
npx @scaffold-llc/sdk env set SESSION_SECRET=change-me PUBLIC_URL=https://pinecrest.example
npx @scaffold-llc/sdk env list   # each var, a secret by name only
npx @scaffold-llc/sdk env unset PUBLIC_URL
npx @scaffold-llc/sdk deploys    # every deploy, newest first
npx @scaffold-llc/sdk status     # up or down, and the last 24 hours: exits 1 while it is down
npx @scaffold-llc/sdk check      # the launch check: exits 1 while a check fails
npx @scaffold-llc/sdk domains add shop.pinecrest.dev   # prints the DNS records to set
npx @scaffold-llc/sdk domains check shop.pinecrest.dev # exits 0 once it is verified
npx @scaffold-llc/sdk rollback dpl_... --restore-database
```

Local env files like `.env` stay on your machine: set those values with `env set`, which redeploys a live app once however many you set. `env unset` removes vars for good the same way, and `env list` shows a secret by name only. `sql` asks the app's database one SELECT as the app's own role in a read-only transaction, so it changes nothing, and prints up to 200 rows as a table. `logs --search` keeps the lines that hold a text, ignoring case, and `--errors` the lines marked as an error, out of the newest 32 MiB of the app's output in the range. `logs --follow` (or `-f`) keeps reading that deploy's log every second and prints each new line until Ctrl+C, or until the log ends, as a build's does once the deploy is live. `check` runs the launch check, prints each check with what it found and the command that closes it, and exits 0 only when none failed, so a launch step in CI stops on it. `status` prints the app's address, whether each deploy on the host is awake, asleep or exited, and the last 24 hours of requests, errors, p95 and downtime, and exits 1 while an outage goes on, the project is suspended or nothing is live, so a cron can watch it. `domains` lists the app's custom domains, and `domains add`, `check` and `remove` take the domain's name. Add `--json` to any command and it prints the command's answer as JSON and nothing else, for an assistant or a script to read. With the package installed, the command is `scaffold` in your npm scripts, like `"deploy": "scaffold deploy"`, and `scaffold --help` lists every command and flag.

## Teach your assistant

A coding assistant that reads skills from the project's folder can learn Scaffold's tasks from files: deploying, fixing a failed deploy, adding sign-in, taking payments and checking a launch. In your app's folder, name the assistant: `claude`, `codex`, `copilot`, `cursor` or `devin`.

```bash
npx @scaffold-llc/sdk skills claude
```

It writes one `SKILL.md` per task where that assistant looks, like `.claude/skills/scaffold-deploy/SKILL.md`, and needs no token. Each skill names the commands to call over MCP, so connect the assistant to Scaffold first.

## Usage

```ts
import { Scaffold, ScaffoldError } from "@scaffold-llc/sdk";

const scaffold = new Scaffold({
  token: process.env.SCAFFOLD_TOKEN, // the default
  baseUrl: "https://scaffold.llc", // the default
  timeout: 30_000, // milliseconds per request
  maxRetries: 2, // for 429 and 5xx answers, timeouts and lost connections, with backoff
  version: "2026-10-01", // the default, sent as Scaffold-Version
  appSecret: process.env.SCAFFOLD_AUTH_SECRET, // the default, for your app's server
});
```

- **Methods** are `scaffold.<resource>.<action>(input)`, named like the command: `scaffold.task.create()` is the `task_create` MCP action and `POST /v1/tasks`. Input is one object with the HTTP API's field names; path, query and body fields go where the route takes them.
- **Lists** like `scaffold.task.list()` answer one page when awaited. Loop with `for await` and you get every item, the SDK fetching each next page as you reach it, and `await scaffold.task.list(input).all()` answers them as one array. Every list works this way: the ones paged by `next_cursor`, the ones that answer a bare array and take the last item as `before` (`credit.ledger_list`, `change.list`, `trash.list`, `record.history` and `app_auth.sign_in_event_list`), and the short ones with a single page.
- **Errors** throw a `ScaffoldError` with the HTTP status, the error's `type`, `message`, `param`, `requestId` and `details`, `retryAfter` in seconds when the answer asked for a wait, and `doc`, the link to [every type and what to do about it](https://scaffold.llc/docs/errors#types). No answer within `timeout` throws one with status `0` and type `timeout`, and a lost connection type `network`.
- **Writes** take an idempotency key as a second argument, `{ idempotencyKey: "launch-2026-10-29" }`, so a retried write returns the first result instead of running twice. Without one the SDK sends its own, so its retries of a write never run it twice. A few writes, like `env.set`, take no key, so what they send or answer, like a secret value, is never kept for a replay: running one again is its retry.
- **Any call** takes `{ signal, timeout, maxRetries }` as its second argument. `signal` cancels the call and its retries, and the call throws the signal's reason: pass a route handler's `request.signal`, or abort when a page moves on. `timeout` and `maxRetries` replace the client's for that one call. An answer that asks for a wait of over a minute is thrown with its `retryAfter`, not waited for.
- **Uploads** of a folder, `scaffold.source.upload({ project_id, dir: "app" })`, send it as one zip, images and other binary files included. They leave out `node_modules`, a `target` folder beside a `Cargo.toml` (a Rust build's output), dot folders like `.git`, and `.env`, `.env.local` and `.env.*.local` files, whose values belong in `env.set`. It needs Node, Bun or Deno; elsewhere, as in an edge runtime, pass your own zip as `archive`.
- **Tokens** act as you in their workspace. Use the SDK with a token only from a server or a script, never from code a browser loads.
- **Your app's users** sign up, sign in and get auth emails through `scaffold.app_auth.sign_up()`, `sign_in()`, `email_send()`, `verify()` and `password_reset()` from your app's server. Pass the user's address as `{ clientIp }` so each user gets their own rate limits; it needs `appSecret`, which Scaffold sets in every server app as `SCAFFOLD_AUTH_SECRET`. Keep it on the server.
- **Sessions** are checked on your server with `await verifyAccessToken(token)`, which answers who a request is from (`sub` is the user's id, with `email`, `role`, `session_id` and `roles`, the roles the project's owners gave them) or throws a `SignatureError`. It reads the project's public keys once and keeps them, so a request calls nothing, and it runs in Node, Bun, Deno and edge middleware. When the access token runs out, `scaffold.app_auth.token_refresh()` trades the refresh token for a new pair. To act as the user, pass `{ accessToken }` to `app_auth.user_get()`, `session_list()`, `session_revoke()`, `password_change()`, `account_update()` and `account_delete()`. `app_auth.sign_out({ project_id, refresh_token })` takes the refresh token instead, so a user can sign out after their access token has expired. [`examples/session.ts`](examples/session.ts) keeps a session in cookies.
- **Realtime** is `scaffold.realtime.publish({ project_id, channel, data })` from your server and, for a signed-in user in a browser or on a server, `for await (const event of scaffold.realtime.subscribe({ project_id, channel }, { accessToken }))`. The loop reads the stream and opens it again when the connection drops or the stream ends, which it does when its access token expires: pass `accessToken` as a function that answers the current token, like the React kit's `getToken`. An event is a `message` with the published `data`, or `skipped` with a `count`. Leave the loop or abort `signal` to close it.
- **Files** are stored with `await scaffold.storage.upload({ project_id, name: "avatars/ada.png", body })`, where `body` is a Blob or File, bytes or text of up to 50 MB, and read with `await scaffold.storage.download({ project_id, name })`, which answers a Blob. A name a file holds already is refused, so an upload never replaces a file. For a file a user picks in a browser, sign a URL on your server with `storage.upload_sign()` and call `uploadFile(url, file, { onProgress })` in the page: the URL is its own permission, so the page holds no token, and `onProgress` gets the bytes `sent` and the `total` as they go.
- **Webhooks and cron runs** are checked with one call each, on Web Crypto, so it works in Node, Bun, Deno and edge runtimes. `await verifyWebhook(rawBody, request.headers.get("scaffold-signature"), secret)` answers the event, with `data` typed by its `type`, and `await verifyCronRun(rawBody, request.headers.get("scaffold-signature"), "/api/cron")` answers the run. Each throws a `SignatureError` unless Scaffold signed that body in the last 5 minutes. A Stripe event forwarded to `/api/stripe/webhook` takes `verifyWebhook` with its `Stripe-Signature` and `SCAFFOLD_STRIPE_WEBHOOK_SECRET`.
- **Types** for every schema in the API are exported by name, like `import type { Task, Run } from "@scaffold-llc/sdk"`.

The full guide is at [scaffold.llc/docs/sdk](https://scaffold.llc/docs/sdk), and every method is in the [command map](https://scaffold.llc/docs/commands).

## React

`@scaffold-llc/sdk/react` signs your app's users in from the browser, takes them to checkout, stores their files and keeps a list live, with ready-made components or your own UI on its hooks. Signing in needs no server code, token or secret: it calls the routes Scaffold opens to an app's own users, which answer any origin. It works with React 18 or later and adds no other dependency.

```tsx
import { ScaffoldProvider, SignedIn, SignedOut, SignIn, UserButton } from "@scaffold-llc/sdk/react";

export function App() {
  return (
    <ScaffoldProvider projectId="prj_...">
      <SignedOut>
        <SignIn />
      </SignedOut>
      <SignedIn>
        <UserButton />
        <Dashboard />
      </SignedIn>
    </ScaffoldProvider>
  );
}
```

- **The provider** goes once around your app with the project's id, which is no secret: `project.list` shows it, and your server has it as `SCAFFOLD_PROJECT_ID`. It keeps the session in `localStorage`, shares it between tabs and renews the access token a minute before it expires.
- **`<SignIn />` and `<SignUp />`** are whole forms. Sign-in takes a password or an emailed 6-digit code and resets a forgotten password. Sign-up creates the user and takes the code that confirms their address, and so does sign-in for a user who never entered it. Each turns into the other in place; with the two on pages of their own, pass `signUpUrl` and `signInUrl`. `onSignIn` is called with the session, to send the user on. `google` adds Continue with Google once the project has a Google client: it goes to Google and back to `redirectTo` or this page, where the provider signs the person in, and `useAuth().signInWithGoogle()` starts the same from your own button. A user with two-factor on is asked for the code from their authenticator app, or a recovery code, before they are signed in, and `signIn`, `verify` and `passwordReset` of `useAuth()` answer null while `challenge` waits for `signInVerify`. Both render nothing for a signed-in user.
- **`<UserButton />`** is the signed-in user as a round button with a menu: who they are, an Account row to `profileUrl`, your own rows and Sign out. Rows are its children, each with the class `scaffold-menu-item`, like `<a className="scaffold-menu-item" href="/billing">Billing</a>`.
- **`<UserProfile />`** is the account page: the user's name, a password change, two-factor with an authenticator app and its recovery codes, every place they are signed in, each with Sign out, and Delete account behind a confirmation that takes their password. A user with no password, who signs in with an emailed link or Google, gets one through an emailed link back to the page (or `redirectTo`), and deletes the account in the 10 minutes after signing in. A new password signs them out everywhere else. It renders nothing for anyone else.
- **`<SignedIn>` and `<SignedOut>`** render their children for one or the other, and nothing until the browser knows which.
- **Roles.** `<Protect role="admin" fallback={...}>` renders its children only for a signed-in user with the role, which the project's owners give with `app_auth.user_roles_set` or your server with `app_auth.server_roles_set`, and `fallback` for anyone else. `useRole("admin")` answers `true` or `false`, or `undefined` until the browser knows who is signed in. A gate only shapes the page: your server checks the role, with `requireUser({ role })` or the `roles` of `verifyAccessToken`.
- **Payments** go through your own Stripe account, connected to the project, so your server opens Stripe's pages and these are the buttons to them. `<CheckoutButton priceId="price_..." />` posts `{ price_id }` to `/api/checkout` and `<CustomerPortalButton />` posts to `/api/billing-portal`, each with the user's access token. Your route answers `{ url }`, the Stripe page to go to, or a failure status with `{ error: { message } }`, which the button shows. `<PricingTable plans={[{ name: "Pro", price: "$12", period: "per month", features: ["Unlimited projects"], priceId: "price_...", featured: true }]} />` lays plans side by side, each with its checkout button, or a link for a plan with an `href` instead. `signInUrl` sends a signed-out visitor to sign in first, and `endpoint` names another route. [`examples/checkout.ts`](examples/checkout.ts) has both routes.
- **Plans.** `<PlanGate plan="pro" priceId="price_pro_monthly">` shows its children only to a signed-in user on the plan, and anyone else an upgrade prompt: checkout when they have no plan, Manage billing when they are on another plan or their payment failed. It asks your server's `/api/subscription` with the user's token, which answers `{ plan, status }` from what your Stripe webhook saved, or `{ plan: null }`. `useSubscription()` answers `{ subscription, hasPlan, isLoading, error, reload }`.
- **File uploads.** `<FileUpload accept="image/*" onUpload={(stored) => save(stored.name)} />` is a place to drop or choose files, each sent with its progress, a Cancel and, when it fails, the reason and a Try again. For each file it posts `{ name, content_type, size }` to `/api/upload-url` with the user's access token. Your route answers `{ url }`, an upload URL it signed with `storage.upload_sign()` under a name it picks, or a failure status with `{ error: { message } }`. The bytes go from the page straight to Scaffold, and `onUpload` gets the stored file. `multiple` takes several at once, `maxSize` is the most bytes a file may have, 50 MB when left out, and `endpoint` names another route. `useFileUpload()` takes the same options for your own UI and answers `{ uploads, refused, add, retry, cancel }`: pass `add` the files of an input or a drop, and each upload has its `sent` fraction, `state` and `failure`.
- **Live data.** `<LiveList endpoint="/api/notes" channel="notes">{(note) => note.text}</LiveList>` shows the rows your route answers the signed-in user, as a JSON array or `{ data: [...] }`, and loads them again each time your server calls `realtime.publish()` on the channel. Any signed-in user can follow any channel, so the message only says that something changed, and each user gets the rows your route lets them see. `useLive(endpoint, { channel })` is the same for your own UI: `{ data, isLoading, error, reload }`. `useChannel(channel, onEvent)` hands you each event as it comes, for messages that are no secret. [`examples/data.ts`](examples/data.ts) has the routes for uploads and live data.
- **Forms.** `<WaitlistForm />` takes an email, and a name with `askName`, and `<ContactForm />` an email and a message. Each posts to the project's form address from the browser, with no server code and no signed-in user, so submissions show on the project's Forms tab. An address that is not one is named on its field before anything is sent, a refusal shows in Scaffold's words with the form still filled in, and a hidden `_gotcha` field catches bots. `form` names the form, `waitlist` or `contact` unless you choose another, `title`, `submitLabel` and `sentMessage` set the words, and `onSent` gets the submission. `useFormSubmit(form)` answers `{ state, error, submit, reset }` for your own form. On a static site with no React, a plain HTML form posts to the same address: [the UI kit page](https://scaffold.llc/docs/ui#forms) has one to copy.
- **Toasts and confirming.** `<Toaster />` once inside the provider shows what `useToast()` makes: `toast("Saved", { tone: "success" })`, or with `action: { label: "Undo", onClick }`, for 5 seconds unless `duration` says otherwise. `<ConfirmDialog open onOpenChange title confirmLabel danger onConfirm={...} />` asks first in a modal dialog with Cancel focused; while `onConfirm`'s promise runs the buttons wait, and if it fails the dialog says why and stays open.
- **Hooks**, for your own UI. `useUser()` answers `{ isLoaded, isSignedIn, user }` and `useSession()` the session with `getToken`. `useAuth()` adds `signUp`, `signIn`, `signOut`, `emailSend`, `verify`, `passwordReset`, `passwordChange`, `accountUpdate` (the user's name) and `accountDelete` (their password when they have one), which take the HTTP API's fields without `project_id` and throw a `ScaffoldError`, and `sessionList()` and `sessionRevoke(id)` for the places the user is signed in. `isLoaded` is false on the server and until the browser has read its stored session, so render nothing that depends on who is signed in before it is true.
- **Email links.** Every auth email carries a link and a 6-digit code. A confirmation or magic link signs the user in when it opens any page under the provider. A password reset link opens `<SignIn />` at its new password step, so it must open a page that renders it: make that page the site URL that `app_auth.settings_update` sets, or pass the page as `redirectTo`, which the same settings must allow. With your own UI, the link's token waits as `recoveryToken` for `passwordReset`.
- **Your server** gets the user from `Authorization: Bearer ${await getToken()}`: `await verifyAccessToken(request.headers.get("authorization"))` from `@scaffold-llc/sdk` answers who it is, or throws a `SignatureError`.
- **Theme.** Components are light unless the page sets a `color-scheme`, which they follow. `theme="dark"`, `"light"` or `"system"` on the provider sets it for them alone, and an object also sets your brand: `theme={{ mode: "dark", accent: "#0f766e", radius: 6, font: "Inter, sans-serif" }}`. The kit works out the accent's shades for light and dark and dark or white text on it; the theme builder on the UI kit docs page writes the object for you. Underneath are CSS variables named `--scaffold-*` for colour, type, space and radius, each colour holding its light and dark value: set any in your own CSS to restyle, like `:root { --scaffold-accent-soft: #e6f2f1; }`. Left out, the font is the page's. Each component also takes a `className`.

## Next.js

`@scaffold-llc/sdk/next` keeps your app's users signed in on the server of a Next.js App Router app, with the session in `HttpOnly` cookies that no script on the page can read.

```ts
// auth.ts
import { scaffoldAuth } from "@scaffold-llc/sdk/next";

export const { currentUser, signIn, signOut, proxy } = scaffoldAuth({ protect: ["/dashboard"] });

// proxy.ts
export { proxy } from "./auth";
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

// app/dashboard/page.tsx
export default async function Dashboard() {
  const user = await currentUser();
  return <p>Signed in as {user?.email}</p>;
}
```

- **`signIn({ email, password })`** and **`verify({ purpose: "magic_link", email, code })`** sign a user in from a Server Function or route handler and answer the user, never the tokens, so the answer is safe to return to a page. A wrong password, an unconfirmed address or a lockout throws a `ScaffoldError`; an unconfirmed address has `details.reason` `"email_not_confirmed"`. A user with two-factor on gets a `challenge` instead of the user, and `signInVerify({ challenge, code })` finishes the sign-in with a code from their authenticator app or a recovery code. `saveSession(session)` keeps a session from any other way of signing in, and `signOut()` ends it at Scaffold and deletes the cookies.
- **`currentUser()`** answers who is signed in, in a server component, route handler or Server Function, or null. It checks the token here, with no call to Scaffold, and also reads an `Authorization: Bearer` header, as the React kit's `getToken` sends. `accessToken()` answers the token itself, for calls that act as the user.
- **`proxy`** renews a session a minute before its access token expires, so the page sees the new token in the same request, and sends a signed-out visitor of a `protect` path to `signInPath`, `/sign-in` unless you name another, with the path they asked for as `next`. Parallel requests share one renewal, because a refresh token used twice ends its session. A Server Function is a POST to its page, so check `currentUser()` inside each one. On Next.js 15 the file is `middleware.ts` and its function `middleware`.
- **Settings** come from the variables every deployed app gets: `SCAFFOLD_PROJECT_ID`, `SCAFFOLD_AUTH_SECRET` and `SCAFFOLD_AUTH_URL`. On your machine pass `{ projectId }`.

## Express and Hono

`requireUser()` protects routes for your app's signed-in users. It lets a request through with a valid access token in `Authorization: Bearer <token>`, as the React kit's `getToken` gives it, and answers anyone else 401 with `{ error: { type, message } }`, the body the React kit's buttons show. `requireUser({ role: "admin" })` also answers a signed-in user without that role 403 `forbidden`. It checks the token here, with no call to Scaffold. Pass `{ projectId }` on your machine; a deployed app has `SCAFFOLD_PROJECT_ID`.

```ts
// Express: the claims are res.locals.user
import type { AccessTokenClaims } from "@scaffold-llc/sdk";
import { requireUser } from "@scaffold-llc/sdk/express";

app.get("/api/notes", requireUser(), (req, res) => {
  const user = res.locals.user as AccessTokenClaims;
  res.json(notesOf(user.sub));
});

// Hono: the claims are c.var.user, typed, in Node, Bun, Deno and edge runtimes
import { requireUser } from "@scaffold-llc/sdk/hono";

const app = new Hono().use("/api/*", requireUser());
app.get("/api/me", (c) => c.json({ email: c.var.user.email }));
```

## Contributing

This repository mirrors `sdk/` of Scaffold's platform repository, where the API is built. `src/generated` comes from the platform's OpenAPI document and command catalog by `npm run generate`, which only runs there, and its CI fails when the committed output is stale. So a change to the API reaches this SDK in the same merge request that makes it.

Issues and pull requests are welcome here for the runtime in `src/client.ts`, the tests and the docs; we apply accepted changes upstream, and the next mirror carries them back.

**Versions.** Every mirror that changes `src/` or `package.json` publishes a release from GitHub Actions, with npm provenance. The version is `major.minor` from `package.json` and the workflow's run number as the patch, so a spec change that only adds methods or fields needs no bump. A change that removes or renames a method or field, or narrows a type, bumps the minor in `package.json` while the SDK is 0.x, and the major from 1.0, in the same merge request. Leave the patch at 0.

```bash
npm ci
npm run typecheck
npm test
```

## License

MIT
