import {authenticate,identityFor} from "../../../lib/aws-auth";
import {db,json,owner,sameOrigin,now,validSlot} from "../../../lib/portfolio";
import {adminId} from "../../../lib/access";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return json({error:"Only the dashboard administrator can manage viewers."},403);
 try{
  const records=(await db().prepare("SELECT email,all_accounts,slots,rationales,active,created_at,updated_at,viewer_id IS NOT NULL AS linked FROM viewer_permissions WHERE owner=? ORDER BY active DESC,email").bind(u).all<any>()).results;
  const events=(await db().prepare("SELECT email,event,details,created_at FROM viewer_permission_events WHERE owner=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(u).all<any>()).results;
  return json({viewers:records.map(r=>({...r,slots:JSON.parse(r.slots)})),events:events.map(r=>({...r,details:JSON.parse(r.details)}))});
 }catch{return json({error:"Viewer permission records are unavailable."},503)}
}
export async function POST(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return json({error:"Only the dashboard administrator can manage viewers."},403);
 if(!sameOrigin(req))return json({error:"Invalid request origin"},403);
 try{
  const b:any=await req.json(),email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email===identityFor(req)?.email)return json({error:"Enter a valid viewer email different from your administrator email."},400);
  const at=now();
  if(b.action==="revoke"){
   if(!await db().prepare("SELECT email FROM viewer_permissions WHERE owner=? AND email=? AND active=1").bind(u,email).first())return json({error:"Active viewer not found."},404);
   const result=await db().batch([db().prepare("UPDATE viewer_permissions SET active=0,updated_at=? WHERE owner=? AND email=?").bind(at,u,email),db().prepare("INSERT INTO viewer_permission_events VALUES(?,?,?,?,?,?)").bind(u,crypto.randomUUID(),email,"Revoked",JSON.stringify({}),at)]);
   return result[0].meta.changes?json({ok:true}):json({error:"Viewer not found."},404)
  }
  if(b.action!=="grant"||b.confirmed!==true||typeof b.allAccounts!=="boolean"||typeof b.rationales!=="boolean"||!Array.isArray(b.slots)||!b.slots.every(validSlot))return json({error:"Select permissions and confirm the access scope."},400);
  const slots=b.allAccounts?[]:[...new Set<number>(b.slots)].sort((a,b)=>a-b);
  if(!b.allAccounts&&!slots.length)return json({error:"Select at least one account or explicitly allow all accounts."},400);
  if(!b.allAccounts){const allowed=(await db().prepare("SELECT slot FROM accounts WHERE owner=? AND archived_at IS NULL AND slot IN (SELECT value FROM json_each(?))").bind(u,JSON.stringify(slots)).all<{slot:number}>()).results;if(allowed.length!==slots.length)return json({error:"One or more accounts no longer exist."},400);}
  await db().batch([
   db().prepare("INSERT INTO viewer_permissions(owner,email,all_accounts,slots,rationales,active,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?) ON CONFLICT(owner,email) DO UPDATE SET all_accounts=excluded.all_accounts,slots=excluded.slots,rationales=excluded.rationales,active=1,updated_at=excluded.updated_at").bind(u,email,b.allAccounts?1:0,JSON.stringify(slots),b.rationales?1:0,at,at),
   db().prepare("INSERT INTO viewer_permission_events VALUES(?,?,?,?,?,?)").bind(u,crypto.randomUUID(),email,"Granted / updated",JSON.stringify({allAccounts:b.allAccounts,slots,rationales:b.rationales}),at)
  ]);
  return json({ok:true});
 }catch{return json({error:"Could not save permissions."},500)}
}
