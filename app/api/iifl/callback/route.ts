import {authenticate} from "../../../../lib/aws-auth";
import {iiflCallbackFields} from "../../../../lib/iifl-auth";
import {adminId} from "../../../../lib/access";
import {Account,BrokerError,db,encrypt,exchange,getAccount,now,ORIGIN,today,validSlot} from "../../../../lib/portfolio";
export const dynamic="force-dynamic";
function back(result:string,slot?:number){if(!ORIGIN)return new Response("Dashboard origin is not configured",{status:503});const url=new URL(ORIGIN+"/");url.searchParams.set("connection",result);if(slot)url.searchParams.set("syncSlot",String(slot));return new Response(null,{status:303,headers:{Location:url.toString(),"Set-Cookie":"iifl_pending=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}})}
export async function GET(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return back("Your dashboard sign-in was not available on return from IIFL. Sign in to Dashamlav Wallet and authorize again in the same browser.");
 let a:Account|null=null,claimed=false;
 // Persist only fixed safe diagnostic text for the matched login attempt.
 async function fail(message:string){if(a){try{if(claimed)await db().prepare("UPDATE accounts SET last_error=?,updated_at=? WHERE owner=? AND slot=? AND archived_at IS NULL AND app_secret=? AND pending IS NULL AND token IS ?").bind(message,now(),u,a.slot,a.app_secret,a.token).run();else if(a.pending)await db().prepare("UPDATE accounts SET last_error=?,pending=NULL,pending_at=NULL,updated_at=? WHERE owner=? AND slot=? AND archived_at IS NULL AND pending=?").bind(message,now(),u,a.slot,a.pending).run()}catch{}}return back(message)}
 try{
 const cookie=req.headers.get("cookie")?.match(/(?:^|;\s*)iifl_pending=(\d+)\.([a-f0-9-]+)/i);const slot=Number(cookie?.[1]);if(!validSlot(slot)||!cookie)return back("Login session cookie was missing on return from IIFL. Use the original private dashboard URL in the same browser and authorize again.");
 const account=await getAccount(u,slot);if(!account||account.pending!==cookie[2])return back("Login session expired or a new authorization was started. Begin again from Accounts.");a=account;
 if(!a.pending_at||Date.now()-a.pending_at>900000)return fail("Login session expired before the broker returned. Start a fresh authorization.");
 const {code,clientId}=iiflCallbackFields(req.url);
 if(!code||code.length>1000||!clientId)return fail("IIFL did not return a valid authorization code and client ID. Check the registered redirect URL and try again.");
 if(clientId.toUpperCase()!==a.client_id.toUpperCase())return fail("IIFL returned a different client ID. Verify the selected account and sign in again.");
 const claim=await db().prepare("UPDATE accounts SET pending=NULL,pending_at=NULL,last_error=? WHERE owner=? AND slot=? AND archived_at IS NULL AND pending=?").bind("IIFL callback received; requesting API session.",u,slot,cookie[2]).run();
 if(claim.meta.changes!==1)return back("Login session already used.");claimed=true;
 const token=await exchange(a,code,clientId);const enc=await encrypt(token);
 const saved=await db().prepare("UPDATE accounts SET token=?,token_date=?,last_error=NULL,updated_at=? WHERE owner=? AND slot=? AND archived_at IS NULL AND app_secret=? AND pending IS NULL AND token IS ?").bind(enc,today(),now(),u,slot,a.app_secret,a.token).run();
 if(saved.meta.changes!==1)return back("Account configuration changed while authorizing. Sign in again.");
 return back("IIFL authorization successful. Retrieving your portfolio now…",slot);
 }catch(e){return fail(e instanceof BrokerError?e.kind:"The dashboard could not complete broker session setup. Verify the developer keys and retry.")}
}
