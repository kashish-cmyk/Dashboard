import {authenticate} from "../../../lib/aws-auth";
import {accessFor,scopeArgs,canSeeSlot} from "../../../lib/access";
import {db,json,owner,validSlot} from "../../../lib/portfolio";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 await authenticate(req);
 if(!owner(req))return json({error:"Sign in required"},401);
 try{const access=await accessFor(req);if(!access)return json({error:"No portfolio permissions"},403);
 const p=new URL(req.url).searchParams,slot=Number(p.get("slot")||0),offset=Number(p.get("offset")||0);
 if((slot!==0&&(!validSlot(slot)||!canSeeSlot(access,slot)))||!Number.isSafeInteger(offset)||offset<0)return json({error:"Invalid report scope"},400);
 const query="FROM snapshots s JOIN accounts a ON a.owner=s.owner AND a.slot=s.slot WHERE s.owner=? AND (?=1 OR s.slot IN (SELECT value FROM json_each(?))) AND (?=0 OR s.slot=?) AND (a.archived_at IS NULL OR (?=1 AND ?<>0))";
 const args=[access.ownerId,...scopeArgs(access),slot,slot,access.role==="admin"?1:0,slot];
 const results=(await db().prepare("SELECT s.slot,s.date,s.captured_at,s.payload,a.label "+query+" ORDER BY s.date,s.slot LIMIT 15 OFFSET ?").bind(...args,offset).all<any>()).results;
 return json({rows:results.map(r=>({slot:r.slot,date:r.date,capturedAt:r.captured_at,label:r.label,snapshot:JSON.parse(r.payload)})),next:results.length===15?offset+15:null});
 }catch{return json({error:"Saved snapshot report unavailable"},503)}
}
