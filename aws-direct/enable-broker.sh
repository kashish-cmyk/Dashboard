#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${EUID} -eq 0 ]] || { echo "Run with sudo."; exit 1; }
FILE=/etc/dashamlav-app/app.env
IP="$(sed -n 's/^DASHAMLAV_AWS_EGRESS_IP=//p' "$FILE")"
[[ "$IP" =~ ^[0-9.]+$ ]] || { echo "Invalid expected IPv4"; exit 1; }
[[ "$(curl -4fsS --noproxy '*' --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')" == "$IP" ]] || { echo "Wrong egress IP; not enabling."; exit 1; }
systemctl is-active --quiet dashamlav-app
curl -4fsS --noproxy '*' --max-time 10 --connect-to "$IP:443:127.0.0.1:443" "https://$IP/api/health" >/dev/null
echo "Confirm you've signed in as administrator, checked /api/egress reports $IP, registered the AWS IP with IIFL, and confirmed the IP-based HTTPS callback is accepted."
read -r -p "Type ENABLE to activate read-only IIFL connections: " confirm </dev/tty
[[ "$confirm" == ENABLE ]] || exit 1
grep -q '^IIFL_CONNECTIONS_ENABLED=false$' "$FILE" || { echo "Already enabled or configuration differs; inspect the setting."; exit 1; }
sed -i 's/^IIFL_CONNECTIONS_ENABLED=false$/IIFL_CONNECTIONS_ENABLED=true/' "$FILE"
chmod 0640 "$FILE"
chown root:dashamlav-app "$FILE"
systemctl restart dashamlav-app
echo "Read-only broker connections enabled; still requires each account's authorization."
