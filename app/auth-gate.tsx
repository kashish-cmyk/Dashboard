"use client";
import {useEffect,useRef,useState} from "react";
import {createClient} from "@aws-amplifygen3/backend-client-js";
import Dashboard from "./dashboard";
export default function AuthGate({backendUrl,publishableKey,origin}:{backendUrl:string,publishableKey:string,origin:string}){
 const client=useRef<ReturnType<typeof createClient>|null>(null);
 const [status,setStatus]=useState<"loading"|"signed-out"|"ready"|"error">("loading");
 useEffect(()=>{
  if(!backendUrl||!publishableKey||!origin){setStatus("error");return}
  let active=true;
  try{
   client.current??=createClient(backendUrl,publishableKey,{auth:{sessionStore:"cookie"}});
   client.current.auth.getSession().then(({data,error})=>{if(active)setStatus(error?"error":data.session?.user?"ready":"signed-out")}).catch(()=>{if(active)setStatus("error")});
  }catch{setStatus("error")}
  return()=>{active=false};
 },[backendUrl,publishableKey,origin]);
 if(status==="ready")return <><div style={{position:"fixed",bottom:16,right:16,zIndex:1000}}><button className="secondary" onClick={async()=>{await client.current?.auth.signOut();setStatus("signed-out")}}>Sign out</button></div><Dashboard origin={origin}/></>;
 return <main style={{maxWidth:480,margin:"12vh auto",padding:24}}><img src="/brand/logo.webp" width="80" height="80" alt="Dashamlav Wallet"/><h1>Dashamlav Wallet</h1>{status==="loading"?<p>Checking your session…</p>:status==="error"?<p>Secure sign-in is unavailable. Check the Amplify backend and DASHAMLAV_ORIGIN configuration.</p>:<><p>Sign in with your verified, permitted email.</p><button className="primary" onClick={()=>{if(client.current&&window.location.origin===origin)location.assign(client.current.auth.hostedSignInUrl({redirectUri:origin+"/"}));else setStatus("error")}}>Sign in</button></>}</main>
}
