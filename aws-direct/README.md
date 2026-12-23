# Dashamlav Wallet: deploy on one AWS Lightsail instance, without a domain

This branch supersedes the separate Render-to-AWS gateway. The Next.js frontend
and API run on the existing Lightsail instance, as an unprivileged systemd
user behind Nginx. PostgreSQL and verified-email Auth remain at Supabase.
All IIFL REST requests use direct IPv4 HTTPS from AWS, with certificate
verification, seven allowed read-only/session endpoints, and an external
IPv4 check before **each** request. If the reported IPv4 is not
`YOUR_STATIC_IPV4`, the app refuses to contact IIFL. Do not register another IP.

## Before installation

* Verify the Lightsail static IPv4 is attached to the existing instance.
* In its IPv4 firewall allow TCP 80 and 443 from the internet (ACME IP
  certificate validation and dashboard HTTPS). Keep a working restricted SSH
  rule; remove any broad all-TCP rule. Do not open 3000 or PostgreSQL.
* Keep port 443 in use by the existing gateway until the installer has obtained
  a trusted IP certificate and the new local app is running.
* In your existing Supabase project, obtain the **publishable** API key in the
  API Keys page. Know the project **database** password for the postgres
  administrator (not your dashboard/user login password). If it is unknown,
  reset it securely in Supabase Database Settings before running this script.
  No password or token needs to be sent in chat or placed in the repository.
* The old Render deployment connected with the database runtime role. As
  approved during installation, the script rotates that role's password and
  terminates its pre-existing DB sessions. This intentionally cuts off the
  previous Render application. It does not delete tables or records. The
  installer refuses to initialize a replacement encryption key if any account
  records exist and no AWS config is present.

## Install

Clone this branch on your AWS SSH terminal and run:
```bash
sudo bash aws-direct/install.sh YOUR_STATIC_IPV4 YOUR_SUPABASE_REF YOUR_SESSION_POOLER_HOST YOUR_ADMIN_EMAIL
```

The script uses current Node 22 LTS, checksum-verified from nodejs.org, Nginx,
a small swap file if required, and Certbot 5.4+ to request a public trusted
six-day IP-address TLS certificate. The renewal job checks automatically and
reloads Nginx. It creates no new cloud instances or paid services. It prompts
for Supabase values locally and stores generated runtime secrets under
`/etc/dashamlav-app/app.env` with restricted permissions. Do not reveal them.

The conditional first-time database changes are a live operation. If the
script fails after rotation, the old Render login may already be invalidated;
rerun to repair. If it fails during certificate issuance, check TCP 80
reachability. The old gateway remains until the cert is issued.

## Verify before enabling IIFL

1. Open `https://YOUR_STATIC_IPV4` without any certificate warning. Sign in as
   the verified administrator.
2. In the same browser visit `https://YOUR_STATIC_IPV4/api/egress`. The
   authenticated endpoint should show `ok: true`, `ipv4: "YOUR_STATIC_IPV4"`,
   and `brokerEnabled: false`.
3. Confirm DB startup via `sudo journalctl -u dashamlav-app -n 30 --no-pager`.
4. Confirm IIFL accepts the callback URL
   `https://YOUR_STATIC_IPV4/api/iifl/callback` and static IPv4
   `YOUR_STATIC_IPV4`. IP-based HTTPS is technically supported by the browser,
   but IIFL's portal must accept the redirect URL; if not, use a domain or
   approved broker redirect arrangement.
5. Run `sudo bash aws-direct/enable-broker.sh`, then authorize each account
   normally through IIFL's official login flow. The API remains read-only.
   Broker authorization may be required each trading day; no unattended token
   reauthentication or scheduler is added by this install.

Tested locally: `node aws-direct/test-egress.mjs` mocks the network and checks
that the broker is not contacted when the IP differs, that the requests use
IPv4/TLS, and that order modification is blocked. `npm run typecheck` and
shell script syntax checks. Live AWS installation and IIFL authorization must
be verified separately. Treat investor data as sensitive; maintain backups.
