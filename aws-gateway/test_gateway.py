"""Run with python3 aws-gateway/test_gateway.py; uses local TLS and mocked broker."""
import base64
import http.client
import json
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import gateway

calls = []
def mock(path, method, token, body):
    calls.append((path, method))
    return 200, b'{"status":"Ok","result":[]}'
gateway.upstream = mock

with tempfile.TemporaryDirectory() as d:
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes",
        "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
        "-addext", "basicConstraints=critical,CA:FALSE", "-addext", "extendedKeyUsage=serverAuth",
        "-keyout", d+"/tls.key", "-out", d+"/tls.crt"], check=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    secret = "a"*64  # Synthetic fixture, never used on real server.
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(d+"/tls.crt", d+"/tls.key")
    srv = gateway.Server(("127.0.0.1", 0), secret.encode(), ctx)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    clientctx = ssl.create_default_context(cafile=d+"/tls.crt")
    def request(path, method="GET", key=secret, auth=None, body=None):
        c = http.client.HTTPSConnection("127.0.0.1", port, context=clientctx, timeout=5)
        headers = {"X-Dashamlav-Gateway-Key": key}
        if auth: headers["Authorization"] = auth
        if body is not None: headers["Content-Type"] = "application/json"
        c.request(method, path, body=body, headers=headers)
        r = c.getresponse()
        status, data = r.status, r.read()
        c.close()
        return status, data
    try:
        assert request("/health")[0] == 200
        assert request("/health", key="wrong")[0] == 401
        assert request("/orders", "POST", auth="Bearer test", body="{}")[0] == 403
        assert request("/holdings?x=1", auth="Bearer test")[0] == 403
        assert request("/holdings")[0] == 400
        assert request("/getusersession", "POST", body='{"checkSum":"bad"}')[0] == 400
        assert request("/getusersession", "POST", body=json.dumps({"checkSum":"b"*64}))[0] == 200
        assert request("/marketdata/marketquotes", "POST", auth="Bearer test",
            body=json.dumps([{"exchange":"NSEEQ","instrumentId":"1"}]))[0] == 200
        assert request("/holdings", auth="Bearer test")[0] == 200
        assert calls == [("/getusersession","POST"),("/marketdata/marketquotes","POST"),("/holdings","GET")]
        env = dict(os.environ, IIFL_GATEWAY_IP="127.0.0.1", IIFL_GATEWAY_KEY=secret,
            IIFL_GATEWAY_CA_B64=base64.b64encode(Path(d+"/tls.crt").read_bytes()).decode())
        # Only test port differs. Production is fixed at 443.
        source = (Path(__file__).parent.parent / "lib/iifl-gateway.ts").read_text()
        test_module = Path(d) / "iifl-gateway.ts"
        test_module.write_text(source.replace("port: 443,", f"port: {port},"))
        js = (
            f'import {{brokerGatewayRequest}} from {json.dumps(test_module.as_uri())};'
            'const r=await brokerGatewayRequest("/holdings","fixture");'
            'if(r.status!==200 || (await r.json()).status!=="Ok")process.exit(2);'
            'try{await brokerGatewayRequest("/orders","fixture",{quantity:1});process.exit(3)}catch{};'
            'process.env.IIFL_GATEWAY_KEY="b".repeat(64);'
            'try{await brokerGatewayRequest("/holdings","fixture");process.exit(4)}catch{};'
            'console.log("Node TLS client, auth error, and read-only allowlist passed.");'
        )
        subprocess.run(["node", "--input-type=module", "-e", js], env=env, check=True)
    finally:
        srv.shutdown()
        srv.server_close()
print("Gateway TLS, authentication, read-only path/method validation, and mocked portfolio requests passed.")
