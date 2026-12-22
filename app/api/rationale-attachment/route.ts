import {authenticate} from "../../../lib/aws-auth";
import {accessFor,adminId,canSeeSlot} from "../../../lib/access";
import {db,json,owner,sameOrigin,now} from "../../../lib/portfolio";
export const dynamic="force-dynamic";
const MAX=3*1024*1024;
function mime(b:Uint8Array){
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return "image/png";
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
 if(b.length>=12&&String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP")return "image/webp";
 return null;
}
export async function GET(req:Request){
 await authenticate(req);
 const u=owner(req);if(!u)return json({error:"Sign in required"},401);
 const id=new URL(req.url).searchParams.get("id");if(!id||! /^[a-f0-9-]{36}$/i.test(id))return json({error:"Attachment not found"},404);
 try{
  const access=await accessFor(req);if(!access||!access.rationales)return json({error:"Attachment not found"},404);
  const row=await db().prepare("SELECT a.object_key,a.mime,a.bytes,t.slot FROM rationale_attachments a JOIN rationale_trades t ON t.owner=a.owner AND t.key=a.trade_key WHERE a.owner=? AND a.id=?").bind(access.ownerId,id).first<{object_key:string,mime:string,bytes:number,slot:number}>();
  if(!row||!canSeeSlot(access,row.slot))return json({error:"Attachment not found"},404);
  const obj=await db().prepare("SELECT body FROM attachment_blobs WHERE object_key=? AND owner=?").bind(row.object_key,access.ownerId).first<{body:Buffer}>();if(!obj)return json({error:"Attachment unavailable"},404);
  return new Response(new Uint8Array(obj.body),{headers:{"Content-Type":row.mime,"Content-Length":String(row.bytes),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Referrer-Policy":"no-referrer"}});
 }catch{return json({error:"Attachment unavailable."},503)}
}
export async function POST(req:Request){
 await authenticate(req);
 const u=adminId(req);if(!u)return json({error:"Only the administrator can upload attachments."},403);
 if(!sameOrigin(req))return json({error:"Invalid request origin"},403);
 if(Number(req.headers.get("content-length")||0)>MAX+65536)return json({error:"Maximum screenshot size is 3 MB."},413);
 let objectKey:string|null=null;
 try{
  const form=await req.formData(),tradeKey=String(form.get("tradeKey")||""),file=form.get("file");
  if(!/^[a-f0-9]{64}$/.test(tradeKey))return json({error:"Invalid trade reference"},400);
  if(!await db().prepare("SELECT key FROM rationale_trades WHERE owner=? AND key=?").bind(u,tradeKey).first())return json({error:"Trade not found"},404);
  if(!(file instanceof File)||file.size===0||file.size>MAX)return json({error:"Choose a PNG, JPEG or WebP screenshot up to 3 MB."},400);
  const advisor=String(form.get("advisor")||"").trim(),registration=String(form.get("registration")||"").trim(),context=String(form.get("context")||"").trim(),raw=String(form.get("messageAt")||"");
  if(!advisor||advisor.length>200||registration.length>80||context.length>2000||form.get("confirmed")!=="true")return json({error:"Provide the advisor name, valid details and confirmation."},400);
  let messageAt:string|null=null;
  if(raw){const t=Date.parse(raw+"+05:30");if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)||!Number.isFinite(t)||t>Date.now())return json({error:"Enter the actual message date and time in IST, or leave it blank."},400);messageAt=new Date(t).toISOString()}
  const data=new Uint8Array(await file.arrayBuffer()),type=mime(data);if(!type)return json({error:"Invalid image. Only PNG, JPEG and WebP are accepted."},400);
  const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",data))].map(v=>v.toString(16).padStart(2,"0")).join("");
  const id=crypto.randomUUID(),uploadedAt=now();
  objectKey="rationale/"+id;
  await db().batch([db().prepare("INSERT INTO attachment_blobs(owner,object_key,body) VALUES(?,?,?)").bind(u,objectKey,Buffer.from(data)),db().prepare("INSERT INTO rationale_attachments(owner,id,trade_key,object_key,filename,mime,bytes,sha256,advisor,registration,message_at,context,uploaded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(u,id,tradeKey,objectKey,file.name.replace(/[\x00-\x1f\x7f]/g,"").slice(0,240)||"Advisor screenshot",type,data.length,hash,advisor,registration,messageAt,context,uploadedAt)]);
  objectKey=null;
  return json({ok:true,id});
 }catch{return json({error:"Could not save screenshot; please try again."},500)}
}
