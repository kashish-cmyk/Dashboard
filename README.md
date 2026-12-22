# Dashamlav Wallet — free Render / Supabase test deployment

This branch is a separate test environment. AWS Amplify remains on main. Do not import real holdings, credentials, or historical evidence before authentication, backups, privacy and broker connectivity are verified.

- Render: Next.js UI and API in a single Free web service in Singapore. Free services sleep when idle; no uptime SLA. No paid workers or cron jobs.
- Supabase: Free PostgreSQL and Auth in Singapore, private dashamlav_private schema, row-level security, only a restricted dedicated runtime login. Advisor uploads are stored privately in the database. Free database storage is limited and can pause after inactivity.
- Verified email/password via Supabase Auth, server-verified identity on every protected API request, short-lived secure HttpOnly cookie. No self-service sign-up is offered in the dashboard. Create approved users in Supabase Auth first and then grant dashboard viewer permissions. The administrator is set through the server environment, not the public repository.
- All broker account configuration and requests are disabled by default. Render Free does not provide dedicated static outbound IP. IIFL authorization/redirect and broker-approved outbound addresses must be confirmed before enabling connections. No daily sync is scheduled in this free test.

## Build / run
```sh
npm ci
npm run build
npm start -- --hostname 0.0.0.0
```

Required Render environment variables (no secrets in Git):
- SUPABASE_URL: project's HTTPS API origin.
- SUPABASE_PUBLISHABLE_KEY: project publishable API key, not service role.
- DATABASE_URL: Supabase session-mode pooler connection string, dedicated least-privileged role with verified TLS. Obtain the actual host from Connect → Session pooler.
- PORTFOLIO_ADMIN_EMAIL: only the verified administrator's email.
- PORTFOLIO_ENCRYPTION_KEY: 64 hexadecimal characters from a random 32-byte key; never expose or rotate without re-encryption.
- IIFL_CONNECTIONS_ENABLED: false for preview.
Optional: SUPABASE_DB_CA (trusted database certificate when required), DASHAMLAV_ORIGIN (exact HTTPS custom origin; defaults to Render's assigned URL).

The schema migration in migrations/ is inherited from the original dashboard. The Supabase project uses an additional restricted runtime role, explicit grants, and RLS on each of its ten private tables. The runtime password is provisioned outside source code; use a unique high-entropy secret. Do not grant public/anonymous/authenticated API roles access to these tables or expose the private schema to the Data API.

Use /api/health for process health. Sign in through the dashboard using a verified permitted Supabase Auth account, then test viewer isolation, reports and private attachments. The Free hosting/database limits are suitable for synthetic test data only. Export and protect evidence independently; backups and ongoing broker access are not assured by free plans.

Previous AWS source and deployment config remains in main.
