Local verification (2026-12-22):
- Native Next.js 16.3.4 production build: PASS (compilation, TS, all API routes).
- Amplify adapter 1.1.1: PASS (exit 0; compute/static/manifest generated, path and bundle-size checks completed). An earlier adapter run reported 23 dependency trace warnings; the final run reused cached traces. Preview runtime checks are still essential.
- Private schema migration on PGlite: PASS.
- PostgreSQL EXPLAIN checks of translated app SQL: 54 passed, 0 failed.
- Mocked verified identity plus actual isolated database: PASS for forged headers, unverified email rejection, viewer scope isolation, direct attachment access, origin guard, archive behavior, preserved records and permission revocation.
- Not verified: AWS CloudWatch logs independently, deployed AWS authentication, managed database relay connectivity, production data migration, IIFL fixed egress, live sync.

Developer reproduction: from the extracted app root run npm ci; then cd validation, npm ci, node test.mjs, node routes.cjs. Tests use only synthetic accounts and local PGlite. Do not run against production.
