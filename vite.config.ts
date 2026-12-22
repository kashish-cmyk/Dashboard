import vinext from "vinext";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { sites } from "./scripts/vite/sites-vite-plugin";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";
configureToolEnvironment(process.cwd());
export default defineConfig({
 server:{host:"127.0.0.1",port:5173,strictPort:true,fs:{deny:[".env",".env.*",".dev.vars",".dev.vars.*","*.{crt,pem}","**/.git/**","**/.wrangler/**","**/.sites-runtime/**","**/Published_Source_v8.zip"]}},
 plugins:[vinext(),sites({mockAuth:true}),cloudflare({viteEnvironment:{name:"rsc",childEnvironments:["ssr"]},inspectorPort:false,config:{main:"./worker/index.ts",compatibility_date:"2026-05-15",compatibility_flags:["nodejs_compat"],d1_databases:[{binding:"DB",database_name:"site-creator-d1",database_id:"00000000-0000-4000-8000-000000000000"}],r2_buckets:[{binding:"BUCKET",bucket_name:"site-creator-r2"}]}})]
});
