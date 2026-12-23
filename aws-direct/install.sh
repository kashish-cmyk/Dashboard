#!/usr/bin/env bash
# Deploy the full private dashboard on the assigned Lightsail instance.
# Review before running. No additional AWS resource is created.
set -Eeuo pipefail
umask 077
[[ ${EUID} -eq 0 ]] || { echo "Run with sudo."; exit 1; }
IP="${1:-}"
REF="${2:-}"
POOLER="${3:-}"
ADMIN="${4:-}"
python3 - "$IP" <<'PYIP'
import ipaddress,sys
try:
    assert ipaddress.IPv4Address(sys.argv[1]).is_global
except (ValueError,AssertionError):
    raise SystemExit("Provide the assigned public IPv4")
PYIP
[[ "$REF" =~ ^[a-z0-9]{20}$ && "$POOLER" =~ ^[a-z0-9-]+[.]pooler[.]supabase[.]com$ && "$ADMIN" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}$ ]] || { echo "Usage: install.sh PUBLIC_IPV4 SUPABASE_PROJECT_REF SESSION_POOLER_HOST ADMIN_EMAIL"; exit 1; }
export NO_PROXY='*' no_proxy='*'
[[ "$(curl -4fsS --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')" == "$IP" ]] || { echo "AWS outbound IP mismatch. Stopping."; exit 1; }
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$HERE")"
SERVICE=dashamlav-app
APP=/opt/$SERVICE
CONF=/etc/$SERVICE
CA_URL=https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
# Do not overwrite a prior installation's secrets or rotate again on rerun.
if [[ -f "$CONF/app.env" ]]; then
  grep -Fxq "DASHAMLAV_AWS_EGRESS_IP=$IP" "$CONF/app.env" &&
    grep -Fxq "SUPABASE_URL=https://$REF.supabase.co" "$CONF/app.env" &&
    grep -Fxq "PORTFOLIO_ADMIN_EMAIL=$ADMIN" "$CONF/app.env" || { echo "Existing deployment configuration differs. Stop and inspect."; exit 1; }
  echo "Existing configuration found; rerun will preserve it."
fi
printf '%s\n' "Preparing existing AWS server; no new billed resources."
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl openssl git nginx postgresql-client snapd xz-utils python3
# Bootstrap supported Node 22 LTS from official distribution if current Node is too old.
NODEHOME=/opt/dashamlav-node
if [[ ! -x "$NODEHOME/bin/node" ]]; then
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) echo "Unsupported CPU architecture"; exit 1;;
  esac
  work="$(mktemp -d)"
  curl -fsS --retry 3 https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt -o "$work/SHASUMS256.txt"
  archive="$(awk -v a="$arch" '$2 ~ ("^node-v22[.][0-9]+[.][0-9]+-linux-" a "[.]tar[.]xz$") {print $2; exit}' "$work/SHASUMS256.txt")"
  [[ -n "$archive" ]] || { echo "Could not locate supported Node distribution"; exit 1; }
  curl -fsS --retry 3 "https://nodejs.org/dist/latest-v22.x/$archive" -o "$work/$archive"
  (cd "$work" && grep -F "  $archive" SHASUMS256.txt | sha256sum --check --status)
  install -d -m 0755 "$NODEHOME"
  tar -xJf "$work/$archive" -C "$NODEHOME" --strip-components=1
  rm -rf "$work"
fi
export PATH="$NODEHOME/bin:$PATH"
node --version
# A small disk-backed swap file helps 1 GB Lightsail instances build Next.js.
# Do not touch an existing swap configuration or risk exhausting disk.
if [[ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 2000000 ]] && [[ "$(awk '/SwapTotal/{print $2}' /proc/meminfo)" -lt 1000000 ]]; then
  [[ "$(df -Pk / | awk 'NR==2{print $4}')" -gt 6000000 ]] || { echo "Insufficient free disk for build and swap."; exit 1; }
  [[ ! -e /dashamlav.swap ]] || { echo "Existing swap file needs manual inspection."; exit 1; }
  fallocate -l 2G /dashamlav.swap
  chmod 0600 /dashamlav.swap
  mkswap /dashamlav.swap >/dev/null
  swapon /dashamlav.swap
  printf '/dashamlav.swap none swap sw 0 0\n' >> /etc/fstab
fi
getent passwd "$SERVICE" >/dev/null || useradd --system --user-group --create-home --home-dir /var/lib/"$SERVICE" --shell /usr/sbin/nologin "$SERVICE"
install -d -m 0750 -o root -g "$SERVICE" "$CONF"
curl -fsS --retry 3 "$CA_URL" -o "$CONF/supabase-ca.crt"
openssl x509 -in "$CONF/supabase-ca.crt" -noout >/dev/null
chown root:"$SERVICE" "$CONF/supabase-ca.crt"
chmod 0640 "$CONF/supabase-ca.crt"
if [[ ! -f "$CONF/app.env" ]]; then
  echo "Supabase setup: use the actual project database password, not your dashboard login password."
  echo "The old Render runtime login will be rotated and its DB sessions terminated."
  echo "This blocks the prior Render service; no database rows will be deleted."
  read -r -p "Type ROTATE to approve replacing the old runtime password: " confirm </dev/tty
  [[ "$confirm" == ROTATE ]] || { echo "Cancelled, no database changes."; exit 1; }
  read -r -s -p "Supabase postgres database password: " admin_password </dev/tty
  echo
  [[ -n "$admin_password" ]] || { echo "Password required."; exit 1; }
  read -r -p "Supabase publishable API key (sb_publishable_...): " publishable </dev/tty
  [[ "$publishable" =~ ^sb_publishable_[A-Za-z0-9_-]+$ ]] || { echo "Expected a publishable key, not a secret key."; exit 1; }
  # TLS verification is mandatory. No password is passed in the command-line arguments.
  DB_ADMIN="host=$POOLER port=5432 dbname=postgres user=postgres.$REF sslmode=verify-full sslrootcert=$CONF/supabase-ca.crt"
  account_count="$(PGPASSWORD="$admin_password" psql "$DB_ADMIN" -X -qAt -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM dashamlav_private.accounts')"
  [[ "$account_count" == 0 ]] || { echo "Existing account records detected. Preserve or migrate the original encryption key before proceeding."; exit 1; }
  runtime_password="$(openssl rand -hex 32)"
  # PostgreSQL SCRAM verifier, equivalent to a securely pre-hashed password.
  # Send the verifier, not the clear password, to ALTER ROLE.
  verifier="$(printf '%s' "$runtime_password" | python3 -c 'import sys,os,base64,hashlib,hmac; p=sys.stdin.buffer.read(); salt=os.urandom(16); it=4096; salted=hashlib.pbkdf2_hmac("sha256",p,salt,it); stored=hashlib.sha256(hmac.new(salted,b"Client Key","sha256").digest()).digest(); server=hmac.new(salted,b"Server Key","sha256").digest(); b=lambda x:base64.b64encode(x).decode(); print(f"SCRAM-SHA-256${it}:{b(salt)}${b(stored)}:{b(server)}")')"
  printf "ALTER ROLE dashamlav_runtime PASSWORD '%s';\n" "$verifier" | PGPASSWORD="$admin_password" psql "$DB_ADMIN" -X -q -v ON_ERROR_STOP=1
  unset verifier
  # Terminate the prior dashboard's existing database connections after rotation.
  PGPASSWORD="$admin_password" psql "$DB_ADMIN" -X -qAt -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename='dashamlav_runtime' AND pid<>pg_backend_pid();" >/dev/null
  unset admin_password
  DB_USER="host=$POOLER port=5432 dbname=postgres user=dashamlav_runtime.$REF sslmode=verify-full sslrootcert=$CONF/supabase-ca.crt"
  PGPASSWORD="$runtime_password" psql "$DB_USER" -X -qAt -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM dashamlav_private.accounts' >/dev/null
  ca="$(base64 -w0 "$CONF/supabase-ca.crt")"
  key="$(openssl rand -hex 32)"
  # Do not print the generated secrets, and don't commit them.
  tmp="$(mktemp "$CONF/app.env.XXXXXX")"
  {
    printf 'SUPABASE_URL=https://%s.supabase.co\n' "$REF"
    printf 'SUPABASE_PUBLISHABLE_KEY=%s\n' "$publishable"
    printf 'DATABASE_URL=postgresql://dashamlav_runtime.%s:%s@%s:5432/postgres\n' "$REF" "$runtime_password" "$POOLER"
    printf 'PORTFOLIO_ENCRYPTION_KEY=%s\nPORTFOLIO_ADMIN_EMAIL=%s\n' "$key" "$ADMIN"
    printf 'SUPABASE_DB_CA_B64=%s\n' "$ca"
    printf 'DASHAMLAV_ORIGIN=https://%s\nDASHAMLAV_AWS_EGRESS_IP=%s\nIIFL_CONNECTIONS_ENABLED=false\n' "$IP" "$IP"
    printf 'NODE_ENV=production\nNEXT_TELEMETRY_DISABLED=1\n'
  } > "$tmp"
  chown root:"$SERVICE" "$tmp"
  chmod 0640 "$tmp"
  mv "$tmp" "$CONF/app.env"
  unset runtime_password key publishable ca
  echo "Private database connection verified."
fi
# Build exactly the checked-out Git commit, with no secrets in the checkout.
install -d -m 0755 -o "$SERVICE" -g "$SERVICE" "$APP"
stage="$(mktemp -d /opt/dashamlav-build.XXXXXX)"
chmod 0755 "$stage"
git -c safe.directory="$REPO" -C "$REPO" archive HEAD | tar -xf - -C "$stage"
chown -R "$SERVICE":"$SERVICE" "$stage"
runuser -u "$SERVICE" -- env PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1400 bash -c 'cd "$1" && npm ci --no-audit --no-fund && npm run build' _ "$stage"
# Avoid overwriting a different process/service without notice.
systemctl stop "$SERVICE" 2>/dev/null || true
if [[ -d "$APP" && -n "$(ls -A "$APP")" ]]; then
  mv "$APP" "$APP.backup.$(date +%s)"
else
  rmdir "$APP"
fi
mv "$stage" "$APP"
cat > /etc/systemd/system/"$SERVICE".service <<UNIT
[Unit]
Description=Dashamlav Wallet private dashboard
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE
Group=$SERVICE
WorkingDirectory=$APP
EnvironmentFile=$CONF/app.env
Environment=PATH=$NODEHOME/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$NODEHOME/bin/node $APP/node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$APP/.next/cache
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
install -d -m 0750 -o "$SERVICE" -g "$SERVICE" "$APP/.next/cache"
systemctl daemon-reload
systemctl enable --now "$SERVICE"
for i in {1..30}; do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null; then break; fi
  sleep 2
done
curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null
echo "Dashboard process running locally; configuring trusted IP HTTPS."
# Require safe Certbot version supporting IP webroot certificates.
if [[ ! -x /snap/bin/certbot ]]; then
  snap install --classic certbot
fi
CERTBOT=/snap/bin/certbot
version="$("$CERTBOT" --version | awk '{print $2}')"
echo "Certbot $version"
dpkg --compare-versions "$version" ge 5.4 || { echo "Certbot 5.4+ is required for IP certificates."; exit 1; }
"$CERTBOT" --help all | grep -- '--ip-address' >/dev/null
install -d -m 0755 /var/www/dashamlav-acme
# Don't modify unrelated Nginx sites on a non-dedicated VM.
if find /etc/nginx/sites-enabled -mindepth 1 -maxdepth 1 ! -name default ! -name dashamlav-ip -print -quit | grep -q .; then
  echo "Other Nginx sites detected. Stop for manual configuration."; exit 1
fi
rm -f /etc/nginx/sites-enabled/default
cat > /etc/nginx/sites-available/dashamlav-ip <<NGINX
server {
    listen 80 default_server;
    server_name $IP;
    access_log off;
    location ^~ /.well-known/acme-challenge/ { root /var/www/dashamlav-acme; }
    location / { return 301 https://$IP\$request_uri; }
}
NGINX
ln -sfn /etc/nginx/sites-available/dashamlav-ip /etc/nginx/sites-enabled/dashamlav-ip
nginx -t && systemctl enable nginx >/dev/null && systemctl reload nginx
# Certificate authority must reach TCP 80. No domain required.
"$CERTBOT" certonly --non-interactive --agree-tos --email "$ADMIN" \
  --preferred-profile shortlived --webroot --webroot-path /var/www/dashamlav-acme \
  --ip-address "$IP" --cert-name "$IP" --keep-until-expiring --deploy-hook 'systemctl reload nginx'
cert="/etc/letsencrypt/live/$IP/fullchain.pem"
priv="/etc/letsencrypt/live/$IP/privkey.pem"
[[ -s "$cert" && -s "$priv" ]] || { echo "Certificate not issued; no public dashboard exposed."; exit 1; }
openssl x509 -in "$cert" -noout -checkip "$IP" | grep -q 'does match'
# Replace the earlier broker-only TLS gateway, now that the full app is ready.
systemctl disable --now dashamlav-gateway.service 2>/dev/null || true
cat >> /etc/nginx/sites-available/dashamlav-ip <<NGINX
server {
    listen 443 ssl default_server;
    server_name $IP;
    ssl_certificate $cert;
    ssl_certificate_key $priv;
    ssl_protocols TLSv1.2 TLSv1.3;
    server_tokens off;
    client_max_body_size 20m;
    access_log off;
    # Avoid recording broker callback query strings and private request data.
    error_log /var/log/nginx/dashamlav-error.log crit;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $IP;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_read_timeout 120s;
        proxy_cache off;
    }
}
NGINX
nginx -t
systemctl reload nginx
# Short-lived certificates require unattended renewal and reload.
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/dashamlav-nginx-reload <<'HOOK'
#!/bin/sh
systemctl reload nginx
HOOK
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/dashamlav-nginx-reload
# Verify a scheduled renewal mechanism; snap certbot normally provides it.
if ! systemctl is-active --quiet snap.certbot.renew.timer; then
  cat > /etc/systemd/system/dashamlav-cert-renew.service <<'RENEW'
[Unit]
Description=Renew Dashamlav IP TLS certificate
[Service]
Type=oneshot
ExecStart=/snap/bin/certbot renew --quiet
RENEW
  cat > /etc/systemd/system/dashamlav-cert-renew.timer <<'TIMER'
[Unit]
Description=Check Dashamlav short-lived certificate every six hours
[Timer]
OnCalendar=*-*-* 00,06,12,18:00:00
Persistent=true
[Install]
WantedBy=timers.target
TIMER
  systemctl daemon-reload
  systemctl enable --now dashamlav-cert-renew.timer
fi
curl -4fsS --max-time 8 --connect-to "$IP:443:127.0.0.1:443" "https://$IP/api/health"
printf '\nDashboard installed: https://%s\n' "$IP"
printf 'IIFL disabled until administrator confirms login and fixed IPv4 diagnostics.\n'
