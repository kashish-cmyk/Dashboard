# AWS Lightsail IIFL gateway

This branch routes all IIFL REST requests from the existing Render app through
a dedicated AWS IPv4, using private certificate trust and a per-installation
secret. It does not add trading functionality or persist broker data on AWS.
The existing dashboard and Supabase storage remain the source of account
configuration, encrypted tokens, and snapshots.

## Install

Use a fresh Ubuntu Lightsail VM with an attached static IPv4. In its browser
SSH terminal, clone this branch from the repository, review this directory,
then run:

```bash
sudo bash aws-gateway/install.sh YOUR_ATTACHED_PUBLIC_IPV4
```

The installer verifies the outbound IPv4 before installing a systemd service
on TCP 443, issuing a one-year IP-address certificate and generating a random
gateway key. It does not send real IIFL requests. It verifies an authenticated
local TLS health check. A repeated run preserves the original credentials.
Do not share the gateway key in chat, emails, screenshots, or GitHub.

## Network and Render settings

In Render, open the existing Dashamlav Wallet service's Connect > Outbound
tab and copy its current CIDR ranges. In Lightsail Networking, allow IPv4 TCP
443 only for those ranges, not the entire internet. Remove any broad 443 rule
that would override the restriction. Preserve working SSH management access.
The gateway binds IPv4 only. Do not open database or other application ports.

After installing, set the following on the existing Render service using its
Environment tab. Keep all original database/auth/encryption variables intact.

- `IIFL_GATEWAY_IP`: verified public IPv4
- `IIFL_GATEWAY_CA_B64`: output of
  `sudo base64 -w0 /etc/dashamlav-gateway/tls.crt; echo` (public certificate)
- `IIFL_GATEWAY_KEY`: output of
  `sudo cat /etc/dashamlav-gateway/gateway.key` (secret; paste directly in Render)
- `IIFL_CONNECTIONS_ENABLED`: retain `false` until gateway installed, branch
  deployed, IP accepted by IIFL, firewall restricted, and settings verified.
  Do not enable this on the old branch, which connects directly to IIFL.

Save settings without deploying; then in the Render service Settings switch
the linked branch to this gateway branch, test the build and private login,
and only then enable the broker connection and redeploy. The broker callback
URL remains the existing Render service's `/api/iifl/callback`. Register the
AWS public IPv4 with IIFL for each account as permitted by the broker. A
successful login is required for each trading day; live API availability and
data coverage depend on IIFL. No unattended broker reauthentication is added.

## Security and operations

The gateway rejects any URL, method, or endpoint not explicitly allowed. It
requires a dedicated secret and TLS with an explicitly trusted certificate and
IP identity check. Broker traffic is HTTPS to the fixed IIFL origin via IPv4;
redirects are not followed. Only the session exchange and read-only portfolio
and quote requests are relayed. The gateway does not log request bodies,
credentials, or broker responses. This small server is intended for a private
test deployment behind the restricted firewall, not a public multi-tenant API.
Rotate the key and certificate using a coordinated maintenance window before
the certificate expires; keep the new key secret and update Render's pinned
certificate at the same time. Do not disable certificate verification.

Check `sudo systemctl status dashamlav-gateway --no-pager`. Rollback: set
`IIFL_CONNECTIONS_ENABLED=false`, restore Render's original branch, and if
needed disable the gateway with
`sudo systemctl disable --now dashamlav-gateway`.
The setup does not need a database credential on the AWS VM.

Local tests: `python3 aws-gateway/test_gateway.py` (Node 22+ and OpenSSL
required) and `npm run typecheck`. The test uses a local mocked broker and
does not prove real IIFL access.
