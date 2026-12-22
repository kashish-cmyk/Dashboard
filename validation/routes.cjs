const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),ts=require("../node_modules/typescript");
const {PGlite}=require("@electric-sql/pglite");
const root=path.resolve(__dirname,"..");
const db=new PGlite();
const C=fs.readFileSync(path.join(root,"lib/aws-db.ts"),"utf8");const e={};new Function("exports",ts.transpileModule(C.slice(C.indexOf("export function translateSql"),C.indexOf("export class Statement")),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(e);const {translateSql}=e;
const fakeDb={prepare(sql){let args=[];return {bind(...a){args=a;return this},async first(){return (await db.query(translateSql(sql),args)).rows[0]??null},async all(){return {results:(await db.query(translateSql(sql),args)).rows}},async run(){let r=await db.query(translateSql(sql),args);return {meta:{changes:r.affectedRows??0}}}}},async batch(statements){await db.exec("BEGIN");try{const results=[];for(const s of statements)results.push(await s.run());await db.exec("COMMIT");return results}catch(e){await db.exec("ROLLBACK");throw e}}};
const identities={admin:{id:"owner",email:"admin@example.test",emailVerified:true},viewer:{id:"viewer",email:"viewer@example.test",emailVerified:true},"other-viewer":{id:"other-viewer",email:"viewer@example.test",emailVerified:true},unverified:{id:"owner",email:"admin@example.test",emailVerified:false}};
process.env.AMPLIFY_BACKEND_URL="https://auth.example.test";process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY="fixture";process.env.DASHAMLAV_ORIGIN="https://dashboard.example.test";process.env.PORTFOLIO_ADMIN_EMAIL="admin@example.test";process.env.PORTFOLIO_ENCRYPTION_KEY="f".repeat(64);
const cache=new Map();
function load(f){f=path.resolve(f);if(cache.has(f))return cache.get(f);if(f.endsWith("lib/aws-db.ts"))return {awsDb:fakeDb};const mod={exports:{}};cache.set(f,mod.exports);const code=ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const req=id=>id==="server-only"?{}:id==="@aws-amplifygen3/auth-js/server"?{createServerAuth:({headers})=>({getUser:async()=>({data:{user:identities[headers.get("cookie")?.replace("fixture=","")]||null},error:null})})}:id.startsWith(".")?load(path.resolve(path.dirname(f),id)+".ts"):require(id);new Function("require","module","exports",code)(req,mod,mod.exports);cache.set(f,mod.exports);return mod.exports}
const route=n=>load(path.join(root,"app/api",n,"route.ts"));
const {today,ORIGIN}=load(path.join(root,"lib/portfolio.ts"));
const day=today(),stamp=new Date().toISOString(),k7="7".repeat(64),k12="a".repeat(64),id7="77777777-7777-4777-8777-777777777777",id12="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const req=(api,user,body,query="",extra={})=>new Request(ORIGIN+"/api/"+api+query,{method:body?"POST":"GET",headers:{cookie:"fixture="+user,Origin:ORIGIN,"Content-Type":"application/json",...extra},...(body?{body:JSON.stringify(body)}:{})});
(async()=>{
 await db.exec("BEGIN;"+fs.readFileSync(path.join(root,"migrations","20261222000000_dashamlav_private.sql"),"utf8")+"COMMIT; SET search_path=dashamlav_private,pg_catalog;");
 for(const [slot,key,id] of [[7,k7,id7],[12,k12,id12]]){
 await fakeDb.prepare("INSERT INTO accounts(owner,slot,label,client_id,app_key,app_secret,updated_at) VALUES(?,?,?,?,?,?,?)").bind("owner",slot,"Fixture "+slot,"CLIENT"+slot,"SECRET_KEY","SECRET_VALUE",stamp).run();
 await fakeDb.prepare("INSERT INTO snapshots VALUES(?,?,?,?,?)").bind("owner",slot,day,stamp,JSON.stringify({metrics:{holdingsValue:slot*100},trades:[]})).run();
 await fakeDb.prepare("INSERT INTO rationale_trades VALUES(?,?,?,?,?,?,?,?,?,?)").bind("owner",key,slot,day,"TEST","TEST","group"+slot,JSON.stringify({symbol:"TEST",timeSource:"",quantity:1}),stamp,stamp).run();
 await fakeDb.prepare("INSERT INTO rationale_attachments VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").bind("owner",id,key,"img"+slot,"fixture.png","image/png",3,"hash","advisor","",null,"",stamp).run();
 await fakeDb.prepare("INSERT INTO attachment_blobs VALUES(?,?,?)").bind("owner","img"+slot,Buffer.from([1,2,3])).run();
 }
 const perms=route("viewer-permissions"),portfolio=route("portfolio"),rationales=route("rationales"),attachments=route("rationale-attachment");
 assert.equal((await portfolio.GET(req("portfolio","unknown",null,"",{"oai-authenticated-user-id":"owner","oai-authenticated-user-email":"admin@example.test"}))).status,401);
 assert.equal((await portfolio.GET(req("portfolio","unverified"))).status,401);
 assert.equal((await portfolio.GET(req("portfolio","viewer"))).status,403);
 assert.equal((await perms.POST(req("viewer-permissions","viewer",{action:"grant"}))).status,403);
 assert.equal((await perms.POST(req("viewer-permissions","admin",{action:"grant",email:"viewer@example.test",allAccounts:false,slots:[7],rationales:true,confirmed:true}))).status,200);
 const ownerData=await(await portfolio.GET(req("portfolio","admin"))).json();assert.equal(ownerData.accounts.length,2);assert.equal(ownerData.access.role,"admin");
 const viewerData=await(await portfolio.GET(req("portfolio","viewer"))).json();assert.deepEqual(viewerData.accounts.map(x=>x.slot),[7]);assert.deepEqual(viewerData.history.map(x=>x.slot),[7]);assert(!JSON.stringify(viewerData).includes("SECRET_VALUE"));
 assert.equal((await portfolio.GET(req("portfolio","other-viewer"))).status,403);
 assert.equal((await portfolio.POST(req("portfolio","viewer",{action:"configure",slot:7}))).status,403);
 assert.equal((await rationales.GET(req("rationales","viewer",null,"?key="+k7))).status,200);
 assert.equal((await rationales.GET(req("rationales","viewer",null,"?key="+k12))).status,404);
 assert.equal((await attachments.GET(req("rationale-attachment","viewer",null,"?id="+id7))).status,200);
 assert.equal((await attachments.GET(req("rationale-attachment","viewer",null,"?id="+id12))).status,404);
 assert.equal((await portfolio.POST(req("portfolio","admin",{action:"remove",slot:7,confirmed:true}, "",{Origin:"https://wrong.example.test"}))).status,403);
 assert.equal((await portfolio.POST(req("portfolio","admin",{action:"remove",slot:7,confirmed:true}))).status,200);
 assert.equal((await attachments.GET(req("rationale-attachment","viewer",null,"?id="+id7))).status,404);
 assert.equal((await db.query("SELECT app_key,app_secret,archived_at FROM accounts WHERE slot=7")).rows[0].app_key,"");
 assert.equal((await db.query("SELECT count(*)::int AS n FROM snapshots WHERE slot=7")).rows[0].n,1);
 assert.equal((await perms.POST(req("viewer-permissions","admin",{action:"revoke",email:"viewer@example.test"}))).status,200);
 assert.equal((await portfolio.GET(req("portfolio","viewer"))).status,403);
 console.log("PASS: verified identity, spoofed headers rejected, unverified email rejected, viewer isolation, direct evidence access, origin guard, removal, preserved records, revocation");
 await db.close();
})().catch(e=>{console.error(e);process.exitCode=1});
