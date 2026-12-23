import {readFile} from "node:fs/promises";
import {EventEmitter} from "node:events";
import assert from "node:assert/strict";
import ts from "typescript";
let observed="198.51.100.20";
const calls=[];
globalThis.mockHttpsRequest=(options,callback)=>{
  calls.push(options);
  const req=new EventEmitter();
  req.destroy=(e)=>{if(e)req.emit("error",e);req.emit("close")};
  req.end=()=>queueMicrotask(()=>{
    const res=new EventEmitter();
    res.statusCode=200;
    res.destroy=(e)=>{if(e)res.emit("error",e)};
    callback(res);
    res.emit("data",Buffer.from(options.hostname==="checkip.amazonaws.com"?observed+"\n":'{"status":"Ok","result":[]}'));
    res.emit("end");
    req.emit("close");
  });
  return req;
};
// Execute the actual source with the transport mocked. No broker calls.
const source=(await readFile(new URL("../lib/iifl-gateway.ts",import.meta.url),"utf8"))
  .replace('import "server-only";','')
  .replace('import {request as httpsRequest} from "node:https";','const httpsRequest: any = globalThis.mockHttpsRequest;');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const adapter=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
process.env.DASHAMLAV_AWS_EGRESS_IP="198.51.100.10";
await assert.rejects(adapter.brokerGatewayRequest("/holdings","test"));
assert.equal(calls.length,1);
assert.equal(calls[0].hostname,"checkip.amazonaws.com");
observed="198.51.100.10";
const r=await adapter.brokerGatewayRequest("/holdings","test");
assert.equal(r.status,200);
assert.equal((await r.json()).status,"Ok");
assert.equal(calls.length,3);
assert.equal(calls[2].hostname,"api.iiflcapital.com");
assert.equal(calls[2].path,"/v1/holdings");
assert(calls.every(x=>x.family===4&&x.rejectUnauthorized===true&&x.agent===false));
await assert.rejects(adapter.brokerGatewayRequest("/orders","test",{quantity:100}));
assert.equal(calls.length,3);
console.log("PASS: mismatch blocks broker, verified IP permits read-only request, all sockets force IPv4, order placement blocked.");
