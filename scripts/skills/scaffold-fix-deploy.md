---
name: scaffold-fix-deploy
description: Find out why a deploy on Scaffold failed or why a live app is erroring, and fix it. Use when a deploy's status is failed, a build breaks, or the app is down, slow or answering errors.
---

# Find out why a deploy failed, and fix it

1. Find the deploy. {{deploy.list}} lists the project's deploys, newest first, and {{deploy.get}} shows one with its status and, when it failed, the reason.
2. Read its build steps with {{deploy.logs}} and `kind: "build"`. The first failing step is the cause. Common ones: none of `go.mod`, `Cargo.toml`, `package.json` or `index.html` at the root of the upload, a Rust app without `Cargo.lock`, a server app on the Free plan, and a built app over the size limit, which the log names with its biggest folders.
3. If it built but did not go live, read the app's own output with `deploy.logs` and `kind: "runtime"`. A server app must listen on `PORT`. A crash on start is most often an env var the code reads that {{env.list}} does not show, or a release command that failed, in which case the earlier deploy keeps serving.
4. If it is live but failing, {{project.health_get}} shows requests, errors and latency per hour over the last day, {{project.status_get}} whether the app is awake, asleep or exited, with its OOM kills, and {{project.alert_get}} the alert firing now.
5. Say what you found in a line before you change anything. Then fix the cause in the code or with {{env.set}}, and deploy again as the scaffold-deploy skill says.
6. If people are hitting the broken deploy now, offer {{deploy.rollback}} first: it puts an earlier deploy back live without a rebuild. Ask before passing `restore_database`, since it puts the database back to the dump taken before that deploy.
