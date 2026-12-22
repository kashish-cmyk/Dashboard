import "server-only";
import {createServerAuth} from "@aws-amplifygen3/auth-js/server";
export type Identity={id:string,email:string};
// A caller can never set this map via request headers. The auth service, not
// an untrusted proxy header, establishes identity for each API invocation.
const verified=new WeakMap<Request,Identity>();
export const identityFor=(req:Request)=>verified.get(req)??null;
export async function authenticate(req:Request){
 const base=process.env.AMPLIFY_BACKEND_URL, key=process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
 if(!base||!key)return null;
 try{
  const auth=createServerAuth({baseUrl:base.replace(/\/$/,"")+"/auth",publishableKey:key,headers:req.headers});
  const {data,error}=await auth.getUser();
  const user=data.user;
  if(error||!user||user.emailVerified!==true||typeof user.id!=="string"||typeof user.email!=="string")return null;
  const value={id:user.id,email:user.email.trim().toLowerCase()};
  verified.set(req,value);return value;
 }catch{return null}
}
