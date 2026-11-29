---
name: scaffold-add-sign-in
description: Add email and password sign-in to an app hosted on Scaffold, using Scaffold's app users instead of a user table of its own. Use when the person asks for sign-up, login, accounts or protected pages in their app.
---

# Add sign-in to an app

Scaffold keeps the app's users: it stores them, emails the link and code that confirm an address, and signs the tokens. The app's server calls it through the `@scaffold-llc/sdk` package. A deployed app is given `SCAFFOLD_PROJECT_ID`, `SCAFFOLD_AUTH_SECRET` and `SCAFFOLD_AUTH_JWKS_URL`, so none of them go in the code or the upload.

If the app's pages are React, the browser half is ready-made in `@scaffold-llc/sdk/react`: `<SignIn />`, `<SignUp />`, `<UserButton />`, the account page `<UserProfile />` and the `<SignedIn>` and `<SignedOut>` gates, under one `<ScaffoldProvider projectId>`. https://scaffold.llc/docs/ui shows each with its code. They keep the session in the browser, so steps 3 to 5 are done for you, and each call the pages make to the app's server sends `Authorization: Bearer` with the token `getToken()` from `useAuth()` answers. Check that header as step 6 says. If the app uses Tailwind and shadcn/ui, `npx shadcn@latest add https://scaffold.llc/r/sign-in.json` (and `user-button.json`, `user-profile.json`) copies the same components in as its own editable source instead.

1. Read first. {{app_auth.settings_get}} shows where the auth emails may link to, and {{app_auth.user_list}} whether the app already has users.
2. Set the site URL the emails link to with {{app_auth.settings_update}}: the app's live address, or its custom domain once that is verified. Say the URL you are setting.
3. In the app's server, add routes that call {{sdk:app_auth.sign_up}}, {{sdk:app_auth.verify}} and {{sdk:app_auth.sign_in}} with `project_id: process.env.SCAFFOLD_PROJECT_ID`. A password signs a user in only once they have confirmed their email.
4. Pass each visitor's address as `clientIp`, so each user spends their own rate limit. Behind Scaffold's edge it is in `X-Forwarded-For`: in Express, set `trust proxy` to 1 so `req.ip` is theirs.
5. Keep the access token and the refresh token where only the server reads them: `HttpOnly` cookies with the `__Host-` prefix and no `Domain`.
6. On each request, check the access token with `verifyAccessToken` from the package. It answers the user's id as `sub` with their `email` and `role`, and throws a `SignatureError` for a token that is missing, changed or expired. Then trade the refresh token with {{sdk:app_auth.token_refresh}} and store both new tokens, as each refresh token works once.
7. Protect each page and API route on the server with that check. A check that runs only in the browser protects nothing.
8. Deploy as the scaffold-deploy skill says, then prove it: sign up with an address the person owns, confirm it, sign in and open a protected page. {{app_auth.email_test_send}} sends them one of the emails as a test. A sent email cannot be taken back, so ask before you send it.
