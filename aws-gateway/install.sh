#!/usr/bin/env bash
# Run with sudo from the checked-out repository on the assigned Lightsail instance.
set -Eeuo pipefail
umask 077
[[ ${EUID} -eq 0 ]] || { echo "Run with sudo"; exit 1; }
ip="${1:-}"
python3 - "$ip" <<'PY'
import ipaddress, sys
try:
    addr = ipaddress.IPv4Address(sys.argv[1])
    assert addr.is_global
except (ValueError, AssertionError):
    raise SystemExit("Provide the server's public IPv4")
PY
actual="$(curl -4fsS --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')"
[[ "$ip" == "$actual" ]] || { echo "Static IP does not match outbound IPv4; stopping."; exit 1; }
for cmd in python3 openssl systemctl install; do command -v "$cmd" >/dev/null; done
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
svc=dashamlav-gateway
conf=/etc/$svc
getent passwd "$svc" >/dev/null || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$svc"
install -d -m 0755 /opt/"$svc"
install -m 0644 "$here/gateway.py" /opt/"$svc"/gateway.py
install -d -o root -g "$svc" -m 0750 "$conf"
if [[ ! -e "$conf/gateway.key" ]]; then
  openssl rand -hex 32 > "$conf/gateway.key"
fi
if [[ ! -e "$conf/tls.crt" && ! -e "$conf/tls.key" ]]; then
  openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 \
    -subj "/CN=$ip" -addext "subjectAltName=IP:$ip" \
    -addext "basicConstraints=critical,CA:FALSE" \
    -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
    -addext "extendedKeyUsage=serverAuth" \
    -keyout "$conf/tls.key" -out "$conf/tls.crt" >/dev/null 2>&1
elif [[ ! -e "$conf/tls.crt" || ! -e "$conf/tls.key" ]]; then
  echo "Incomplete certificate configuration; stopping."; exit 1
fi
openssl x509 -in "$conf/tls.crt" -noout -checkip "$ip" | grep -q 'does match' || { echo "Certificate IP mismatch; stopping."; exit 1; }
openssl x509 -in "$conf/tls.crt" -checkend 86400 -noout || { echo "Certificate expired or expiring; stopping."; exit 1; }
chown root:"$svc" "$conf"/{gateway.key,tls.key,tls.crt}
chmod 0640 "$conf"/{gateway.key,tls.key,tls.crt}
cat > /etc/systemd/system/"$svc".service <<'UNIT'
[Unit]
Description=Dashamlav Wallet restricted IIFL gateway
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=dashamlav-gateway
Group=dashamlav-gateway
ExecStart=/usr/bin/python3 /opt/dashamlav-gateway/gateway.py
Restart=on-failure
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "$svc" >/dev/null
systemctl restart "$svc"
sleep 2
systemctl is-active --quiet "$svc"
# Verify TLS and gateway auth locally without exposing the secret in argv.
{ printf 'header = "X-Dashamlav-Gateway-Key: '; tr -d '\n' < "$conf/gateway.key"; printf '"\n'; } | \
  curl -4fsS --max-time 8 --cacert "$conf/tls.crt" --connect-to "$ip:443:127.0.0.1:443" \
    --config - "https://$ip/health"
printf '\nGateway installed. No broker requests were sent. Configure your Lightsail firewall and Render settings next.\n'
