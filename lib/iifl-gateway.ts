import "server-only";
import {request as httpsRequest} from "node:https";
import {isIP} from "node:net";

const API = "api.iiflcapital.com";
const CHECK = "checkip.amazonaws.com";
const allowed = new Map([
  ["/getusersession", "POST"],
  ["/holdings", "GET"], ["/positions", "GET"], ["/trades", "GET"],
  ["/limits", "GET"], ["/orders", "GET"], ["/marketdata/marketquotes", "POST"],
]);
type Result = {status:number; bytes:Buffer};

// Direct TLS socket, IPv4 exclusively, no proxy and no redirect following.
// Host and path are selected only by the internal broker adapter.
async function directHttps(host: typeof API | typeof CHECK, path:string, method:string, headers:Record<string,string|number>, body:Buffer|undefined, max:number, timeoutMs:number):Promise<Result>{
  return new Promise((resolve,reject)=>{
    const req=httpsRequest({hostname:host,port:443,path,method,family:4,agent:false,rejectUnauthorized:true,headers},res=>{
      const status=res.statusCode??502;
      if(status<200||(status>=300&&status<400)||status>599){
        res.destroy(); reject(new Error("Unexpected upstream response")); return;
      }
      let length=0;const chunks:Buffer[]=[];
      res.on("data",(chunk:Buffer)=>{
        length+=chunk.length;
        if(length>max){res.destroy(new Error("Response too large"));req.destroy();return}
        chunks.push(chunk);
      });
      res.on("error",reject);
      res.on("aborted",()=>reject(new Error("Upstream connection interrupted")));
      res.on("end",()=>resolve({status,bytes:Buffer.concat(chunks)}));
    });
    const timer=setTimeout(()=>req.destroy(new Error("Upstream timeout")),timeoutMs);
    req.on("close",()=>clearTimeout(timer));
    req.on("error",reject);
    req.end(body);
  });
}

// Fail closed before EVERY broker request if the IPv4 check does not match.
// Never trust a browser-reported IP or a proxy header.
export async function verifyAwsEgress():Promise<string>{
  const expected=process.env.DASHAMLAV_AWS_EGRESS_IP??"";
  if(isIP(expected)!==4)throw new Error("Expected AWS egress IPv4 not set");
  const r=await directHttps(CHECK,"/","GET",{"Accept":"text/plain"},undefined,128,8000);
  const actual=r.bytes.toString("utf8").trim();
  if(r.status!==200||actual!==expected)throw new Error("AWS egress IPv4 verification failed");
  return actual;
}

// Keep prior function name so all existing portfolio callers use the same gate.
export async function brokerGatewayRequest(path:string,token?:string,body?:unknown):Promise<Response>{
  const method=body===undefined?"GET":"POST";
  if(allowed.get(path)!==method)throw new Error("Broker endpoint not allowed");
  if(path==="/getusersession"){
    const b=body as {checkSum?:unknown};
    if(token||!b||typeof b.checkSum!=="string"||!/^[0-9a-f]{64}$/i.test(b.checkSum))throw new Error("Invalid session exchange");
  }else if(!token||!/^[!-~]{1,8192}$/.test(token))throw new Error("Broker session required");
  const payload=body===undefined?undefined:Buffer.from(JSON.stringify(body));
  if(payload&&payload.length>64*1024)throw new Error("Broker request too large");
  await verifyAwsEgress();
  const r=await directHttps(API,"/v1"+path,method,{
    "Accept":"application/json",
    ...(token?{"Authorization":"Bearer "+token}:{}),
    ...(payload?{"Content-Type":"application/json","Content-Length":payload.length}:{})
  },payload,16*1024*1024,16000);
  return new Response([204,205,304].includes(r.status)?null:new Uint8Array(r.bytes),{status:r.status});
}
