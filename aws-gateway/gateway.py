"""Restricted TLS gateway for Dashamlav Wallet. No order-writing API exists here."""
import hmac
import http.client
import json
import os
import re
import socket
import ssl
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "api.iiflcapital.com"
PATHS = {
    "/getusersession": "POST",
    "/holdings": "GET", "/positions": "GET", "/trades": "GET",
    "/limits": "GET", "/orders": "GET",
    "/marketdata/marketquotes": "POST",
}
MAX_REQUEST = 64 * 1024
MAX_RESPONSE = 16 * 1024 * 1024
UPSTREAM_CONTEXT = ssl.create_default_context()

class IPv4HTTPSConnection(http.client.HTTPSConnection):
    """Use IPv4 so broker sees the reserved IPv4 even if AAAA is available."""
    def connect(self):
        last = None
        for family, stype, proto, _, sockaddr in socket.getaddrinfo(
            self.host, self.port, socket.AF_INET, socket.SOCK_STREAM
        ):
            sock = socket.socket(family, stype, proto)
            sock.settimeout(self.timeout)
            try:
                sock.connect(sockaddr)
                self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
                return
            except OSError as exc:
                sock.close()
                last = exc
        raise last or OSError("No IPv4 address")

def valid_body(path, data):
    try:
        item = json.loads(data)
    except (ValueError, UnicodeError):
        return False
    if path == "/getusersession":
        return (isinstance(item, dict) and set(item) == {"checkSum"}
                and isinstance(item["checkSum"], str)
                and bool(re.fullmatch(r"[0-9a-fA-F]{64}", item["checkSum"])))
    if path == "/marketdata/marketquotes":
        return (isinstance(item, list) and 1 <= len(item) <= 100
                and all(isinstance(x, dict) and set(x) == {"exchange", "instrumentId"}
                    and isinstance(x["exchange"], str)
                    and bool(re.fullmatch(r"[A-Za-z0-9]{1,20}", x["exchange"]))
                    and isinstance(x["instrumentId"], (str, int))
                    and not isinstance(x["instrumentId"], bool)
                    and bool(re.fullmatch(r"[A-Za-z0-9._-]{1,64}", str(x["instrumentId"])))
                    for x in item))
    return False

def upstream(path, method, token, body):
    headers = {"Accept": "application/json", "Accept-Encoding": "identity"}
    if token:
        headers["Authorization"] = token
    if body is not None:
        headers["Content-Type"] = "application/json"
    conn = IPv4HTTPSConnection(HOST, 443, timeout=10, context=UPSTREAM_CONTEXT)
    try:
        conn.request(method, "/v1" + path, body=body, headers=headers)
        resp = conn.getresponse()
        if 300 <= resp.status < 400:
            raise ValueError("Unexpected redirect")
        raw = resp.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise ValueError("Response too large")
        return resp.status, raw
    finally:
        conn.close()

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "DashamlavGateway"
    sys_version = ""

    def log_message(self, *_args):
        # Never log request headers, paths, broker tokens, or response bodies.
        pass

    def reply(self, status, body, gateway_error=False):
        self.close_connection = True
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if gateway_error:
            self.send_header("X-Dashamlav-Gateway-Error", "1")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def fail(self, status, message):
        self.reply(status, json.dumps({"status": "Error", "message": message}).encode(), gateway_error=True)

    def handle_request(self):
        key = self.headers.get_all("X-Dashamlav-Gateway-Key") or []
        if len(key) != 1 or not hmac.compare_digest(key[0].encode(), self.server.secret):
            return self.fail(401, "Gateway authentication required")
        if self.headers.get_all("Transfer-Encoding"):
            return self.fail(400, "Unsupported transfer encoding")
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) > 1 or (lengths and not re.fullmatch(r"[0-9]{1,6}", lengths[0])):
            return self.fail(400, "Invalid content length")
        size = int(lengths[0]) if lengths else 0
        if size > MAX_REQUEST:
            return self.fail(413, "Request too large")
        if self.path == "/health" and self.command == "GET" and size == 0:
            return self.reply(200, b'{"status":"Ok","gateway":"read-only"}')
        if PATHS.get(self.path) != self.command:
            return self.fail(403, "Endpoint not allowed")
        auth = self.headers.get_all("Authorization") or []
        if self.path == "/getusersession":
            if auth:
                return self.fail(400, "Unexpected authorization")
            token = None
        else:
            if len(auth) != 1 or not re.fullmatch(r"Bearer [!-~]{1,8192}", auth[0]):
                return self.fail(400, "Broker session required")
            token = auth[0]
        body = None
        if self.command == "POST":
            if not size or self.headers.get_content_type() != "application/json":
                return self.fail(400, "JSON body required")
            body = self.rfile.read(size)
            if len(body) != size or not valid_body(self.path, body):
                return self.fail(400, "Invalid request body")
        elif size:
            return self.fail(400, "Unexpected body")
        try:
            status, raw = upstream(self.path, self.command, token, body)
        except (OSError, http.client.HTTPException, ValueError):
            return self.fail(502, "Broker unreachable")
        return self.reply(status, raw)

    do_GET = handle_request
    do_POST = handle_request
    do_HEAD = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_CONNECT = handle_request

class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 16

    def __init__(self, address, secret, context):
        self.secret = secret
        self.context = context
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, Handler)

    def process_request(self, request, addr):
        if not self.slots.acquire(blocking=False):
            return self.shutdown_request(request)
        try:
            super().process_request(request, addr)
        except Exception:
            self.slots.release()
            self.shutdown_request(request)
            raise

    def process_request_thread(self, request, addr):
        wrapped = None
        try:
            request.settimeout(12)
            wrapped = self.context.wrap_socket(request, server_side=True)
            self.finish_request(wrapped, addr)
        except (OSError, ValueError):
            pass
        finally:
            self.shutdown_request(wrapped or request)
            self.slots.release()

    def handle_error(self, *_args):
        # Avoid dumping any potentially sensitive input to logs.
        pass

def main():
    path = Path(os.environ.get("DASHAMLAV_CONFIG_DIR", "/etc/dashamlav-gateway"))
    secret = (path / "gateway.key").read_bytes().strip()
    if not re.fullmatch(rb"[0-9a-f]{64}", secret):
        raise SystemExit("Invalid gateway configuration")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(path / "tls.crt", path / "tls.key")
    port = int(os.environ.get("DASHAMLAV_PORT", "443"))
    Server(("0.0.0.0", port), secret, ctx).serve_forever()

if __name__ == "__main__":
    main()
