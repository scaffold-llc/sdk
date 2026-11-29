---
name: scaffold-deploy
description: Deploy an app or a static site to Scaffold and report its live address. Use when the person asks to deploy, publish, ship or put their app live on Scaffold.
---

# Deploy an app to Scaffold

1. Find the project. {{workspace.list}} gives the workspaces and {{project.list}} the projects in one. If this app has none, say so and create it with {{project.create}}: the `static` template for a site of plain files, the `node` template for a server app. A Go, Rust or Node app needs the Paid plan.
2. Check what the upload will be before you send it. The app's files sit at the root, not in a folder, and the first of these there decides what it is: `go.mod` for a Go app, `Cargo.toml` with `Cargo.lock` for a Rust app, `package.json` with a start script or main file for a Node app, `index.html` for a static site. A server app listens on `PORT` and reads its database from `DATABASE_URL`. Leave out `node_modules`, `target` and every `.env` file.
3. Set what the app reads from its environment with {{env.set}}, never in a file in the upload. {{env.list}} shows the names set already. Setting several, pass `deploy: false` on all but the last, so a live app redeploys once.
4. With a terminal, `npx @scaffold-llc/sdk deploy` zips the folder, uploads it, deploys it and follows the build to its live address, so it does steps 5 to 7. It reads `SCAFFOLD_TOKEN`, a token the person makes in Settings, then Apps and tokens. Ask them to set it in their own terminal, never to paste it into the chat.
5. Without a terminal, send the files with {{source.upload_files}}.
6. Deploy the upload with {{deploy.create}}. It answers the deploy queued, since a build takes minutes. Say so.
7. Read the result with {{deploy.get}} when the person asks, not in a loop. Call the address live only once its status is `live`. If it is `failed`, give the reason it names and follow the scaffold-fix-deploy skill.
8. Tell the person the live address, and that {{deploy.rollback}} puts the earlier deploy back live if this one is wrong.
