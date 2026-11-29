---
name: scaffold-launch
description: Check what still stands between an app hosted on Scaffold and real users, and close each gap. Use when the person asks whether their app is ready to launch, go public or take real customers.
---

# Get ready to launch

Start with {{project.launch_check}}. It runs the checks below in one read, from what Scaffold stores, and names the command that closes each gap. Payments come back as not known when a Stripe account is linked, because only Stripe knows whether it takes live charges. In a terminal, `npx @scaffold-llc/sdk check` prints the same checks and exits 1 while one fails.

Every line here is a read. Read further where a check failed or is not known before you change anything, then tell the person what is ready and what is not, in one list.

1. A deploy is live. {{project.get}} shows the newest deploy and its status, whether maintenance mode is on, and whether Scaffold has the project suspended.
2. No alert is firing. {{project.alert_get}} shows the one firing now, and {{project.health_get}} the errors of the last day.
3. Every custom domain is verified. {{domain.list}} shows where each stands and the DNS records it still needs. Once the person has changed their DNS, {{domain.check}} checks it now.
4. No secrets are in the upload. {{source.file_list}} lists the files of the live deploy's upload: there should be no `.env` and no key files. Their values belong in {{env.set}}, and {{env.list}} shows the names set.
5. Sign-in emails link to the real address. {{app_auth.settings_get}} shows the site URL: it should be the address people will use.
6. Payments can charge. {{app_payments.account_get}} shows whether the linked Stripe account can charge and pay out, and what Stripe still needs. An account in test mode takes no real money.
7. The database has a backup. {{app_db.backup_list}} lists them on the Paid plan: one daily and one before each deploy's migrations, each kept 6 days.
8. The app fits its plan. {{project.limits_get}} shows the CPU, memory and disk it runs under and what it uses now.

Then close one gap at a time: say the change, make it, and read again to show it closed. Only an owner can set the alert line with {{project.alert_set}} or turn maintenance mode off with {{project.maintenance_set}}.
