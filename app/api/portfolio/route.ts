import {authenticate} from "../../../lib/aws-auth";
import {iiflLoginUrl} from "../../../lib/iifl-auth";
import {accessFor,adminId,scopeArgs} from "../../../lib/access";
import {captureSaved} from "../../../lib/rationale";
import {Account,db,encrypt,decrypt,getAccount,json,now,owner,ORIGIN,safeSync,sameOrigin,today,validSlot} from "../../../lib/portfolio";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 await authenticate(req);
 const identity=owner(req);if(!identity)return json({error:"Sign in required"},401);
 try{
 const access=await accessFor(req);if(!access)return json({error:"No portfolio permissions have been granted to this account."},403);const u=access.ownerId,scope=scopeArgs(access);
 const rows=(await db().prepare("SELECT * FROM accounts WHERE owner=? AND archived_at IS NULL AND (?=1 OR slot IN (SELECT value FROM json_each(?))) ORDER BY slot").bind(u,...scope).all<Account>()).results;
 const snapshots=(await db().prepare("SELECT s.slot,s.date,s.captured_at,s.payload FROM snapshots s JOIN (SELECT slot,max(date) date FROM snapshots WHERE owner=? GROUP BY slot) latest ON s.slot=latest.slot AND s.date=latest.date WHERE s.owner=? AND EXISTS(SELECT 1 FROM accounts a WHERE a.owner=s.owner AND a.slot=s.slot AND a.archived_at IS NULL) AND (?=1 OR s.slot IN (SELECT value FROM json_each(?)))").bind(u,u,...scope).all<any>()).results;
 const history=(await db().prepare("SELECT slot,date,captured_at,json_extract(payload,'$.metrics') AS metrics FROM snapshots WHERE owner=? AND EXISTS(SELECT 1 FROM accounts a WHERE a.owner=snapshots.owner AND a.slot=snapshots.slot AND a.archived_at IS NULL) AND date>=date('now','-366 days') AND (?=1 OR slot IN (SELECT value FROM json_each(?))) ORDER BY date DESC").bind(u,...scope).all<any>()).results;
 const archived=access.role==="admin"?(await db().prepare("SELECT slot,label,client_id,archived_at FROM accounts WHERE owner=? AND archived_at IS NOT NULL ORDER BY archived_at DESC").bind(u).all<{slot:number,label:string,client_id:string,archived_at:string}>()).results.map(a=>({slot:a.slot,label:a.label,clientMask:"••••"+a.client_id.slice(-4),archivedAt:a.archived_at})):[];
 return json({archivedAccounts:archived,accounts:rows.map(a=>{const s=snapshots.find(x=>x.slot===a.slot);return {slot:a.slot,label:a.label,configured:true,clientMask:access.role==="admin"?"••••"+a.client_id.slice(-4):null,status:a.token&&a.token_date===today()?(a.last_error?"Check sync":"Authorized"):a.pending&&a.pending_at&&Date.now()-a.pending_at<=900000?"Authorization pending":a.last_error?"Authorization incomplete":"Login required",error:access.role==="admin"?(a.pending&&a.pending_at&&Date.now()-a.pending_at>900000?"IIFL did not complete the callback within 15 minutes. Verify the registered redirect URL and start again.":a.last_error||(!a.token&&a.pending?"Waiting for IIFL to return to this dashboard.":null)):null,snapshot:s?{date:s.date,capturedAt:s.captured_at,...JSON.parse(s.payload)}:null}}),history:history.map(x=>({...x,metrics:JSON.parse(x.metrics||"{}")})),date:today(),access:{role:access.role,rationales:access.rationales,allAccounts:access.allAccounts}});
 }catch(e){const candidate=(e as {code?:unknown})?.code;const code=typeof candidate==="string"&&/^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{2,60})$/.test(candidate)?candidate:"UNKNOWN";console.error("[portfolio-read] database failure:",code);return json({error:"Database unavailable. Please try again."},503)}
}
export async function POST(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return json({error:"Only the administrator can change broker connections or refresh broker data."},403);
 if(!sameOrigin(req))return json({error:"Invalid request origin"},403);
 try{
 const body=await req.json();const {action,slot}=body as any;
 if(action==="syncAll"){const rows=(await db().prepare("SELECT * FROM accounts WHERE owner=? AND archived_at IS NULL AND token_date=? AND token IS NOT NULL").bind(u,today()).all<Account>()).results;const results=[];for(const a of rows)results.push(await safeSync(a));try{await captureSaved(u,today(),today())}catch{}return json({results})}
 if(action==="configure"||action==="login"||action==="sync"||action==="syncAll"){if(process.env.IIFL_CONNECTIONS_ENABLED!=="true")return json({error:"Broker connection disabled on this free preview until IIFL approves the server outbound IP."},409)}
 if(action==="configure"){
  const {label,clientId,appKey,appSecret,consent}=body as any;
  if(consent!==true||typeof label!=="string"||!label.trim()||label.length>80||typeof clientId!=="string"||! /^[a-zA-Z0-9_-]{2,40}$/.test(clientId)||typeof appKey!=="string"||!appKey.trim()||appKey.length>300||typeof appSecret!=="string"||appSecret.trim().length<8||appSecret.length>1000)return json({error:"Check all fields and confirm account-holder consent."},400);
  const key=await encrypt(appKey.trim()),secret=await encrypt(appSecret.trim());
  if(slot===undefined||slot===null){
    const restored=await db().prepare("UPDATE accounts SET label=?,app_key=?,app_secret=?,archived_at=NULL,token=NULL,token_date=NULL,pending=NULL,pending_at=NULL,last_error=NULL,updated_at=? WHERE owner=? AND upper(client_id)=upper(?) AND archived_at IS NOT NULL RETURNING slot").bind(label.trim(),key,secret,now(),u,clientId).first<{slot:number}>();
    if(restored)return json({ok:true,slot:restored.slot});
    // Allocate the next stable ID and reject a duplicate client atomically, including concurrent requests.
    const row=await db().prepare("INSERT INTO accounts(owner,slot,label,client_id,app_key,app_secret,updated_at) SELECT ?,COALESCE((SELECT max(slot) FROM accounts WHERE owner=?),0)+1,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM accounts WHERE owner=? AND upper(client_id)=upper(?)) RETURNING slot").bind(u,u,label.trim(),clientId,key,secret,now(),u,clientId).first<{slot:number}>();
    return row?json({ok:true,slot:row.slot}):json({error:"This IIFL client is already configured. Edit its existing setup instead."},409);
  }
  if(!validSlot(slot))return json({error:"Invalid account"},400);
  const a=await getAccount(u,slot);
  if(!a)return json({error:"Account not found. Add a new account instead."},404);
  if(a.client_id.toUpperCase()!==clientId.toUpperCase())return json({error:"This account belongs to a different client. Add a new account instead."},409);
  await db().prepare("UPDATE accounts SET label=?,app_key=?,app_secret=?,token=NULL,token_date=NULL,pending=NULL,pending_at=NULL,last_error=NULL,updated_at=? WHERE owner=? AND slot=? AND archived_at IS NULL").bind(label.trim(),key,secret,now(),u,slot).run();
  return json({ok:true,slot});
 }
 if(!validSlot(slot))return json({error:"Invalid account"},400);
 const a=await getAccount(u,slot);
 if(!a)return json({error:"Configure account first"},400);
 if(action==="login"){if(!ORIGIN)return json({error:"Start broker authorization using the original dashboard URL: "+ORIGIN},400);const state=crypto.randomUUID();const url=iiflLoginUrl(await decrypt(a.app_key));await db().prepare("UPDATE accounts SET pending=?,pending_at=?,last_error=? WHERE owner=? AND slot=? AND archived_at IS NULL").bind(state,Date.now(),"Waiting for IIFL login and callback. If you return manually, verify the developer app redirect URL.",u,slot).run();return json({url},200,{"Set-Cookie":"iifl_pending="+slot+"."+state+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=900"})}
 if(action==="sync"){if(!a.token||a.token_date!==today())return json({error:"Complete IIFL authorization before refreshing."},409);const result=await safeSync(a);try{await captureSaved(u,today(),today(),slot)}catch{}return json(result)}
 if(action==="remove"){if((body as any).confirmed!==true)return json({error:"Confirm account removal first."},400);const result=await db().prepare("UPDATE accounts SET archived_at=?,app_key='',app_secret='',token=NULL,token_date=NULL,pending=NULL,pending_at=NULL,last_error=NULL,updated_at=? WHERE owner=? AND slot=? AND archived_at IS NULL").bind(now(),now(),u,slot).run();return result.meta.changes===1?json({ok:true}):json({error:"Account already removed."},409)}
 if(action==="disconnect"){await db().prepare("UPDATE accounts SET token=NULL,token_date=NULL,pending=NULL,pending_at=NULL,last_error=NULL WHERE owner=? AND slot=? AND archived_at IS NULL").bind(u,slot).run();return json({ok:true})}
 if(action==="rename"){const label=(body as any).label;if(typeof label!=="string"||!label.trim()||label.length>80)return json({error:"Enter a valid name"},400);await db().prepare("UPDATE accounts SET label=? WHERE owner=? AND slot=? AND archived_at IS NULL").bind(label.trim(),u,slot).run();return json({ok:true})}
 return json({error:"Invalid action"},400)
 }catch{return json({error:"Unable to complete operation. Credentials were not displayed. Try again."},500)}
}
