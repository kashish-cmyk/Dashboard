import {awsDb} from "../../../lib/aws-db";
export const dynamic="force-dynamic";
// Once per running instance, verify the restricted runtime connection without
// reading portfolio values or blocking Render's liveness checks. Only the
// server log contains a coarse outcome; the public endpoint exposes no data.
let checked=false;
export function GET(){
 if(!checked){
  checked=true;
  void awsDb.prepare("SELECT 1 FROM accounts LIMIT 0").all().then(
   ()=>console.info("[storage-startup] ready"),
   (e:unknown)=>{const candidate=(e as {code?:unknown})?.code;const code=typeof candidate==="string"&&/^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{2,60})$/.test(candidate)?candidate:"UNKNOWN";console.error("[storage-startup] unavailable:",code)}
  );
 }
 return Response.json({status:"ok"},{headers:{"Cache-Control":"no-store"}});
}
