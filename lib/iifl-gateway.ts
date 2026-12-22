import {request as httpsRequest} from "node:https";
import {isIP} from "node:net";

const MAX_RESPONSE = 16 * 1024 * 1024;
const allowed = new Map([
  ["/getusersession", "POST"],
  ["/holdings", "GET"], ["/positions", "GET"], ["/trades", "GET"],
  ["/limits", "GET"], ["/orders", "GET"],
  ["/marketdata/marketquotes", "POST"],
]);

// This module runs only in server-side API routes. Never use NEXT_PUBLIC variables.
export async function brokerGatewayRequest(path: string, token?: string, body?: unknown): Promise<Response> {
  const ip = process.env.IIFL_GATEWAY_IP ?? "";
  const key = process.env.IIFL_GATEWAY_KEY ?? "";
  const caB64 = process.env.IIFL_GATEWAY_CA_B64 ?? "";
  if (isIP(ip) !== 4 || !/^[0-9a-f]{64}$/.test(key) || !caB64)
    throw new Error("Broker gateway not configured");
  const ca = Buffer.from(caB64, "base64");
  if (!ca.toString("utf8").includes("-----BEGIN CERTIFICATE-----"))
    throw new Error("Broker gateway certificate unavailable");
  const method = body === undefined ? "GET" : "POST";
  if (allowed.get(path) !== method) throw new Error("Broker gateway endpoint blocked");
  const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    // Explicit CA, hostname/IP checking, no redirects, no fallback to the broker's direct URL.
    const req = httpsRequest({
      hostname: ip, port: 443, path, method, ca, rejectUnauthorized: true,
      agent: false,
      headers: {
        Accept: "application/json", "X-Dashamlav-Gateway-Key": key,
        ...(token ? {Authorization: "Bearer " + token} : {}),
        ...(data ? {"Content-Type":"application/json", "Content-Length":data.length} : {}),
      },
    }, res => {
      const status = res.statusCode ?? 502;
      if (res.headers["x-dashamlav-gateway-error"] === "1" || status < 200 || (status >= 300 && status < 400) || status > 599) {
        res.destroy();
        reject(new Error("Unexpected gateway response"));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_RESPONSE) {
          res.destroy(new Error("Gateway response too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("aborted", () => reject(new Error("Gateway response interrupted")));
      res.on("end", () => {
        try {
          const payload = Buffer.concat(chunks);
          resolve(new Response([204,205,304].includes(status) ? null : new Uint8Array(payload), {status}));
        } catch (e) { reject(e); }
      });
    });
    const timeout = setTimeout(() => req.destroy(new Error("Gateway timeout")), 20000);
    req.on("close", () => clearTimeout(timeout));
    req.on("error", reject);
    req.end(data);
  });
}
