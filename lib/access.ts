import {identityFor} from "./aws-auth";
import {db,owner,validSlot} from "./portfolio";
export type Access={role:"admin"|"viewer",ownerId:string,allAccounts:boolean,slots:number[],rationales:boolean};
const normalize=(s:string|null|undefined)=>s?.trim().toLowerCase()||"";
export function adminId(req:Request){const id=owner(req),email=normalize(identityFor(req)?.email),configured=normalize(process.env.PORTFOLIO_ADMIN_EMAIL);return id&&email&&configured&&email===configured?id:null}
export async function accessFor(req:Request):Promise<Access|null>{
 const id=owner(req),email=normalize(identityFor(req)?.email);if(!id||!email||!normalize(process.env.PORTFOLIO_ADMIN_EMAIL))return null;
 const admin=adminId(req);if(admin)return {role:"admin",ownerId:admin,allAccounts:true,slots:[],rationales:true};
 const records=(await db().prepare("SELECT owner,viewer_id,all_accounts,slots,rationales FROM viewer_permissions WHERE email=? AND active=1 LIMIT 2").bind(email).all<{owner:string,viewer_id:string|null,all_accounts:number,slots:string,rationales:number}>()).results;
 if(records.length!==1)return null;const grant=records[0];if(grant.viewer_id&&grant.viewer_id!==id)return null;
 if(!grant.viewer_id){const result=await db().prepare("UPDATE viewer_permissions SET viewer_id=? WHERE owner=? AND email=? AND active=1 AND (viewer_id IS NULL OR viewer_id=?)").bind(id,grant.owner,email,id).run();if(result.meta.changes!==1)return null;}
 const slots=JSON.parse(grant.slots);if(!Array.isArray(slots)||!slots.every(validSlot))return null;
 const active=(await db().prepare("SELECT slot FROM accounts WHERE owner=? AND archived_at IS NULL AND (?=1 OR slot IN (SELECT value FROM json_each(?)))").bind(grant.owner,grant.all_accounts,JSON.stringify(slots)).all<{slot:number}>()).results;
 return {role:"viewer",ownerId:grant.owner,allAccounts:grant.all_accounts===1,slots:active.map(a=>a.slot),rationales:grant.rationales===1};
}
export function canSeeSlot(a:Access,slot:number){return a.role==="admin"||a.slots.includes(slot)}
export function scopeArgs(a:Access):[number,string]{return [a.role==="admin"?1:0,JSON.stringify(a.slots)]}
