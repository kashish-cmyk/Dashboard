# Dashamlav Wallet — AWS Amplify Gen 3 migration candidate

**Do not deploy this directly to production.** Validate a private preview using test data and review the current AWS backend/migration state first.

## What failed

Application: `dashboard`; environment: `production`; region: `eu-north-1`; deployment: `<failed-deployment-id>`.

The provided log shows `npm ci` completed and the Amplify adapter invoked `npm run build`. The old package.json defined that as `node scripts/run-framework.mjs build`. Node could not find that file in the extracted build directory. The helper actually exists in the original site source (published v8) but dispatches to Cloudflare/Vinext tooling, not the native Next.js server build Amplify expects. GitHub inspection confirmed that the previous repository upload contained only root-level files and a compressed source archive; it omitted the application and helper directories. Amplify does not automatically extract this archive as the application source. The npm warnings preceded the error and are not the reported fatal error.

The fixed build script uses `next build`. `amplify.jsonc` pins the adapter to the observed version, 1.1.1, and outputs to .amplify. The code now has an AWS server-side DB connector, PostgreSQL schema migration, private attachment storage, verified Amplify identity and app-level viewer authorization. The original published site remains untouched.

## Before deploying

1. Use a current AWS CLI with Gen 3 commands; authenticate with your own AWS account, not credentials pasted into chat or source files. Verify `aws sts get-caller-identity` reports your intended AWS account.
2. From the extracted source root, review the existing app, its environments, and the original upload. Retrieve logs:
   ```sh
   aws logs get-log-events --region eu-north-1 --log-group-name /aws/amplifygen3/dashboard/build --log-stream-name "<failed-deployment-id>" --start-from-head
   aws amplifygen3 logs get --log-type build --deployment-id "<failed-deployment-id>" --env production --region eu-north-1
   aws amplifygen3 migration list --env production --region eu-north-1
   ```
   Review migration filenames and checksums against the current deployed environment; preserve all previously applied migration files unchanged. Merge the candidate config with existing settings, rather than overwriting production auth or deleting a backend. The included migration creates a private schema for this app; it does not import old data.
3. For private **preview**, review AWS backend provisioning, billing, permissions and region before enabling the managed PostgreSQL and auth backend. Set deployment environment variables in the AWS console or CLI. Required settings:

   | Variable | Value |
   | --- | --- |
   | DASHAMLAV_ORIGIN | Exact HTTPS origin of the intended preview URL, no path |
   | PORTFOLIO_ADMIN_EMAIL | Your chosen administrator email, verified through AWS Auth |
   | PORTFOLIO_ENCRYPTION_KEY | Unique cryptographically random 32-byte key, encoded as 64 hex characters; set as a secret accessible to the application runtime. Do not rotate without a credential re-encryption plan. |
   | AMPLIFY_BACKEND_URL, AMPLIFY_BACKEND_PUBLISHABLE_KEY | Provided by Amplify's managed backend; use its actual values, not placeholders |
   | Database connector settings | Provided by the Amplify backend. The compute role must be allowed to connect. |

   Do not use NEXT_PUBLIC_ for secrets. Do not store broker credentials in configuration, ZIPs, Git, logs or chat. Enable email verification. The in-app Viewer Permissions panel grants access only after secure sign-in, and new sign-ins without a matching permission are denied. Review AWS auth settings and ensure the intended origin is trusted (Amplify environment URLs already are).
4. Build and test locally:
   ```sh
   npm ci
   npm run build
   npx @aws-amplifygen3/adapter-nextjs@1.1.1
   ```
   For a repeat build, clean only generated .next and .amplify directories if stale build state exists. The build should include the app's API routes. The adapter may report trace warnings; verify runtime dependencies in preview, not solely a successful build.
5. Only when ready, from the app root, deploy to the **preview** environment with `aws amplifygen3 deploy --env preview --region eu-north-1`. Do not use `--allow-destroy`. The backend migration is applied before the app build, so review migrations before this action. Use synthetic data first.
6. Test hosted sign-in, admin-only settings, viewer grant/revoke, account-specific visibility, attachment access, export, holdings/positions, sync and error handling. Confirm API requests cannot be authenticated by forged headers. Confirm private schema access is limited to the server and not public SQL clients. Verify logs contain no broker credentials.
7. Confirm the IIFL redirect URL and **actual outbound server IP** with IIFL. The old office broadband/leaseline IP is not automatically the cloud server's outbound IP. This migration does not establish static egress, guarantee broker authorization, migrate credentials, or schedule daily sync; arrange those separately.
8. After preview passes, back up the current production data and verify the rollback plan. Database migrations are not automatically rolled back when a website deployment is rolled back. Obtain explicit approval before production deployment.

## Scope and limitations

- Dashboard frontend, branded assets, account management, reports, holdings, performance, trade rationale, viewer roles and evidence upload UI retained.
- Attachments now stored in a private PostgreSQL bytea table (3 MB cap for server request limits). Existing attachments are not copied.
- Owner IDs in the new authentication system are different from the original site's. Plan and validate any data transfer and ownership mapping separately. No existing account, trade, viewer, screenshot, secret or token was exported.
- Local PostgreSQL migration and query checks were performed on an isolated PostgreSQL-compatible WASM instance. Access-control tests used mocked authenticated identities; AWS live authentication and database connection have not yet been tested. IIFL connectivity remains unverified.
- Legacy Cloudflare tooling and migration SQL are not required for this package. The included managed Postgres migration is the active database definition.
- News/rationale records must preserve evidence timestamps, label retrospective research as such, and not claim a news item caused a trade without trader confirmation. The source retains the original evidence and analysis workflow rather than guaranteeing regulatory compliance.

## AWS documentation

- https://docs.aws.amazon.com/amplify/latest/userguide/yml-specification-syntax.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-data.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth-config.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-server-code.html
- https://docs.aws.amazon.com/amplify/latest/userguide/environment-variables.html
