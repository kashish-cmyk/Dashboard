import {authenticate,cookie,signIn} from "../../../lib/aws-auth";
import {accessFor} from "../../../lib/access";
import {json,sameOrigin} from "../../../lib/portfolio";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 if(!await authenticate(req))return json({authenticated:false},401);
 try{const access=await accessFor(req);return access?json({authenticated:true,role:access.role}):json({error:"Your verified email has not been granted dashboard access."},403)}catch{return json({error:"Secure database unavailable."},503)}
}
export async function POST(req:Request){
 if(!sameOrigin(req))return json({error:"Invalid request origin"},403);
 if(!req.headers.get("content-type")?.startsWith("application/json"))return json({error:"Invalid request"},400);
 try{
  const raw=await req.text();
  if(raw.length>4000)return json({error:"Invalid request"},400);
  const {action,email,password}=JSON.parse(raw);
  if(action==="logout")return json({ok:true},200,{"Set-Cookie":cookie("",0)});
  if(action!=="login"||typeof email!=="string"||email.length>254||typeof password!=="string"||password.length>256)return json({error:"Invalid credentials"},400);
  const session=await signIn(email.trim(),password);
  if(!session)return json({error:"Sign-in failed. Check your credentials and verified email."},401);
  return json({ok:true},200,{"Set-Cookie":cookie(session.token,session.maxAge)});
 }catch{return json({error:"Sign-in unavailable. Try again."},503)}
}
