import "server-only";
// Render/Supabase variant; existing route imports preserved.
export type Identity={id:string,email:string};
const verified=new WeakMap<Request,Identity>();
export const identityFor=(req:Request)=>verified.get(req)??null;
export const SESSION_COOKIE="__Host-dashamlav-session";
function authConfig(){
 const url=new URL(process.env.SUPABASE_URL||"");
 const key=process.env.SUPABASE_PUBLISHABLE_KEY;
 if(url.protocol!=="https:"||!url.hostname.endsWith(".supabase.co")||url.username||url.password||url.pathname!=="/"||!key)throw new Error("Auth configuration missing");
 return {base:url.origin+"/auth/v1",key};
}
function identity(user:any):Identity|null{
 return user&&typeof user.id==="string"&&typeof user.email==="string"&&user.email_confirmed_at?{id:user.id,email:user.email.trim().toLowerCase()}:null;
}
export function sessionToken(req:Request){
 return req.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(SESSION_COOKIE+"="))?.slice(SESSION_COOKIE.length+1)||"";
}
export async function authenticate(req:Request){
 const token=sessionToken(req);
 if(!token||token.length>3500||! /^[A-Za-z0-9_.-]+$/.test(token))return null;
 try{
  const {base,key}=authConfig();
  const res=await fetch(base+"/user",{headers:{apikey:key,Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!res.ok)return null;
  const value=identity(await res.json());
  if(value)verified.set(req,value);
  return value;
 }catch{return null}
}
export async function signIn(email:string,password:string){
 const {base,key}=authConfig();
 const r=await fetch(base+"/token?grant_type=password",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({email,password}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok)return null;
 const body=await r.json() as {user?:unknown,access_token?:unknown,expires_in?:unknown};
 const user=identity(body.user);
 if(!user||typeof body.access_token!=="string"||body.access_token.length>3500||! /^[A-Za-z0-9_.-]+$/.test(body.access_token)||typeof body.expires_in!=="number"||!Number.isFinite(body.expires_in)||body.expires_in<=0)return null;
 return {token:body.access_token,maxAge:Math.min(3600,Math.floor(body.expires_in)),user};
}
export function cookie(token:string,maxAge:number){
 return SESSION_COOKIE+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+maxAge;
}
