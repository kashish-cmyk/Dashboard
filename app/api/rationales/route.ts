import {authenticate} from "../../../lib/aws-auth";
import {accessFor,adminId,scopeArgs,canSeeSlot} from "../../../lib/access";
import {db,json,owner,sameOrigin,today,validSlot,now} from "../../../lib/portfolio";
import {captureSaved,classify,dayOffset,executionTime,isDate,processPending,searchGroup} from "../../../lib/rationale";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 await authenticate(req);
 const identity=owner(req);if(!identity)return json({error:"Sign in required"},401);
 try{
 const access=await accessFor(req);if(!access||!access.rationales)return json({error:"Trading rationale access has not been granted."},403);const u=access.ownerId,scope=scopeArgs(access);
 const p=new URL(req.url).searchParams,key=p.get("key");
 if(key){
  const t=await db().prepare("SELECT t.*,a.label FROM rationale_trades t LEFT JOIN accounts a ON a.owner=t.owner AND a.slot=t.slot WHERE t.owner=? AND t.key=?").bind(u,key).first<any>();if(!t||!canSeeSlot(access,t.slot))return json({error:"Trade not found"},404);
  const searches=(await db().prepare("SELECT id,status,items,fetched_at,detail,lookup FROM rationale_searches WHERE owner=? AND group_key=? ORDER BY fetched_at DESC,id DESC LIMIT 10").bind(u,t.group_key).all<any>()).results;
  const notes=(await db().prepare("SELECT id,basis,note,source,created_at FROM rationale_notes WHERE owner=? AND trade_key=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(u,key).all<any>()).results;
  const attachments=(await db().prepare("SELECT id,filename,mime,bytes,sha256,advisor,registration,message_at,context,uploaded_at FROM rationale_attachments WHERE owner=? AND trade_key=? ORDER BY uploaded_at,id").bind(u,key).all<any>()).results;
  const analyses=(await db().prepare("SELECT id,analysis,created_at FROM rationale_analysis WHERE owner=? AND trade_key=? ORDER BY created_at DESC,id DESC").bind(u,key).all<any>()).results;
  const trade=JSON.parse(t.trade),execution=executionTime(trade,t.date);const evidence=searches.map(s=>({...s,items:JSON.parse(s.items)}));const split=classify(evidence[0]?.items||[],execution);
  return json({record:{key:t.key,slot:t.slot,label:t.label||"Account "+t.slot,date:t.date,trade,execution,capturedAt:t.captured_at,recordedAt:t.recorded_at,lookup:t.lookup},searches:evidence.map(s=>({id:s.id,status:s.status,fetchedAt:s.fetched_at,detail:s.detail,lookup:s.lookup,...classify(s.items,execution)})),pre:split.pre,other:split.other,attachments,analyses,notes:notes.map(n=>({id:n.id,basis:n.basis,note:n.note,source:n.source?JSON.parse(n.source):null,createdAt:n.created_at}))});
 }
 const from=p.get("from")||dayOffset(today(),-30),to=p.get("to")||today();if(!isDate(from)||!isDate(to)||from>to||to>today())return json({error:"Invalid date range"},400);
 const slot=Number(p.get("slot")||0);if(slot!==0&&!validSlot(slot))return json({error:"Invalid account"},400);
 const offset=Math.max(0,Math.min(100000,Number(p.get("offset")||0)||0));const q=(p.get("q")||"").slice(0,100).toLowerCase();
 const where="t.owner=? AND (?=1 OR t.slot IN (SELECT value FROM json_each(?))) AND t.date>=? AND t.date<=? AND (?=0 OR t.slot=?) AND (instr(lower(t.symbol),?)>0 OR instr(lower(t.lookup),?)>0)";
 const args=[u,...scope,from,to,slot,slot,q,q];
 const rows=(await db().prepare("SELECT t.key,t.slot,t.date,t.trade,t.recorded_at,t.captured_at,t.lookup,a.label,(SELECT status FROM rationale_searches s WHERE s.owner=t.owner AND s.group_key=t.group_key ORDER BY fetched_at DESC,id DESC LIMIT 1) AS status,(SELECT count(*) FROM rationale_notes n WHERE n.owner=t.owner AND n.trade_key=t.key) AS reviews,(SELECT count(*) FROM rationale_attachments n WHERE n.owner=t.owner AND n.trade_key=t.key) AS attachment_count,(SELECT count(*) FROM rationale_analysis n WHERE n.owner=t.owner AND n.trade_key=t.key) AS analysis_count FROM rationale_trades t LEFT JOIN accounts a ON a.owner=t.owner AND a.slot=t.slot WHERE "+where+" ORDER BY t.date DESC,t.recorded_at DESC,t.key LIMIT 80 OFFSET ?").bind(...args,offset).all<any>()).results;
 const count=await db().prepare("SELECT count(*) AS count FROM rationale_trades t WHERE "+where).bind(...args).first<{count:number}>();
 return json({rows:rows.map(t=>{const trade=JSON.parse(t.trade);return {key:t.key,slot:t.slot,date:t.date,label:t.label||"Account "+t.slot,trade,execution:executionTime(trade,t.date),capturedAt:t.captured_at,recordedAt:t.recorded_at,lookup:t.lookup,status:t.status||"Pending",reviews:t.reviews,attachmentCount:t.attachment_count,analysisCount:t.analysis_count}}),count:count?.count||0});
 }catch{return json({error:"Rationale records are temporarily unavailable."},503)}
}
export async function POST(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return json({error:"Only the administrator can change rationale records."},403);
 if(!sameOrigin(req))return json({error:"Invalid request origin"},403);
 try{
 const body:any=await req.json();
 if(body.action==="capture"){
   const to=body.to||today(),from=body.from||dayOffset(to,-30);if(!isDate(from)||!isDate(to)||from>to||to>today()||Date.parse(to)-Date.parse(from)>90*86400000)return json({error:"Capture supports a maximum 90-day range at a time."},400);
   const slot=body.slot??0;if(slot!==0&&!validSlot(slot))return json({error:"Invalid account"},400);return json({inserted:await captureSaved(u,from,to,slot)});
 }
 if(body.action==="process")return json(await processPending(u));
 if(typeof body.key!=="string"||body.key.length!==64)return json({error:"Invalid trade reference"},400);
 const t=await db().prepare("SELECT * FROM rationale_trades WHERE owner=? AND key=?").bind(u,body.key).first<any>();if(!t)return json({error:"Trade not found"},404);
 if(body.action==="retry"){const last=await db().prepare("SELECT fetched_at FROM rationale_searches WHERE owner=? AND group_key=? ORDER BY fetched_at DESC LIMIT 1").bind(u,t.group_key).first<{fetched_at:string}>();if(last&&Date.now()-Date.parse(last.fetched_at)<60000)return json({error:"Wait one minute before refreshing the same evidence search."},429);return json(await searchGroup(u,t))}
 if(body.action==="analysis"){
   const analysis=typeof body.analysis==="string"?body.analysis.trim():"";if(!analysis||analysis.length>10000||body.confirmed!==true)return json({error:"Enter your own analysis and confirm the date of entry."},400);
   await db().prepare("INSERT INTO rationale_analysis(owner,id,trade_key,analysis,created_at) VALUES(?,?,?,?,?)").bind(u,crypto.randomUUID(),body.key,analysis,now()).run();return json({ok:true});
 }
 if(body.action==="note"){
   const basis=String(body.basis||"");const note=String(body.note||"").trim();if(!["Public news actually relied on","Analyst recommendation actually relied on","Technical / independent analysis","Risk management / hedge / exit","Other actual basis","Basis unknown or not recorded"].includes(basis)||!note||note.length>5000)return json({error:"Choose the actual basis and provide an honest note."},400);
   let source=null;if(body.source?.url||body.source?.title||body.source?.publishedAt){const title=String(body.source.title||"").trim().slice(0,300),url=new URL(String(body.source.url||""));if(!title||url.protocol!=="https:"||url.username||url.password||url.href.length>1500)return json({error:"Enter a genuine HTTPS source and title."},400);const date=String(body.source.publishedAt||"");let publishedAt=null;if(date){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+"+05:30")))return json({error:"Enter the actual source publication date/time in IST."},400);publishedAt=new Date(date+"+05:30").toISOString()}source={title,url:url.href,publishedAt,providedBy:"Account owner (not independently verified)"}}
   await db().prepare("INSERT INTO rationale_notes(owner,id,trade_key,basis,note,source,created_at) VALUES(?,?,?,?,?,?,?)").bind(u,crypto.randomUUID(),body.key,basis,note,source?JSON.stringify(source):null,now()).run();return json({ok:true});
 }
 return json({error:"Invalid action"},400)
 }catch{return json({error:"Rationale action could not be completed. Please try again."},500)}
}
