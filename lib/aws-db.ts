import "server-only";
import pg from "pg";
type Executor = Pick<pg.Pool,"query"> | pg.PoolClient;
let poolPromise: Promise<pg.Pool> | undefined;
function getPool(){
 if(!poolPromise) poolPromise=(async()=>{
  const url=new URL(process.env.DATABASE_URL||"");
  if(!["postgresql:","postgres:"].includes(url.protocol)||!(url.hostname.endsWith(".pooler.supabase.com")||url.hostname.endsWith(".supabase.co")))throw Error("Database not configured");
  url.search="";
  const caB64=process.env.SUPABASE_DB_CA_B64;
  const ca=caB64?Buffer.from(caB64,"base64").toString("utf8"):process.env.SUPABASE_DB_CA?.replace(/\\n/g,"\n");
  return new pg.Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true,...(ca?{ca}:{})},max:4,idleTimeoutMillis:15000,connectionTimeoutMillis:15000,maxLifetimeSeconds:3000,types:{getTypeParser:(oid,format)=>oid===20?(v:string)=>Number(v):pg.types.getTypeParser(oid,format)}});
 })().catch(err=>{poolPromise=undefined;throw err});
 return poolPromise;
}
type QueryParam=string|number|boolean|Buffer|null;
export function translateSql(sql:string){
 let idx=0;
 // Only application-owned SQL templates (no incoming text) pass here.
 return sql.replace(/json_each\(\?\)/g,"jsonb_array_elements_text(?::jsonb) AS j(value)")
  .replace(/SELECT value FROM jsonb_array_elements_text/g,"SELECT value::integer FROM jsonb_array_elements_text")
  .replace("json_extract(payload,'$.metrics')","(payload::jsonb -> 'metrics')::text")
  .replace("date('now','-366 days')","to_char(CURRENT_DATE-366,'YYYY-MM-DD')")
  .replace(/\binstr\(/g,"strpos(")
  .replace(/\btoken IS \?/g,"token IS NOT DISTINCT FROM ?")
  .replace(/\?/g,()=>"$"+(++idx));
}
export class Statement{
 constructor(readonly sql:string,readonly args:QueryParam[]=[]){}
 bind(...args:QueryParam[]){return new Statement(this.sql,args)}
 async execute(executor?:Executor){
  if(executor)return executor.query(translateSql(this.sql),this.args);
  const client=await (await getPool()).connect();
  try{await client.query("SET search_path=dashamlav_private,pg_catalog");return await client.query(translateSql(this.sql),this.args)}finally{client.release()}
 }
 async first<T=any>():Promise<T|null>{const r=await this.execute();return (r.rows[0]??null) as T|null}
 async all<T=any>():Promise<{results:T[]}>{const r=await this.execute();return {results:r.rows as T[]}}
 async run(){const r=await this.execute();return {meta:{changes:r.rowCount??0}}}
}
export const awsDb={
 prepare(sql:string){return new Statement(sql)},
 async batch(stmts:Statement[]){
  if(!stmts.length)return [];
  const c=await (await getPool()).connect();
  try{await c.query("BEGIN");await c.query("SET LOCAL search_path=dashamlav_private,pg_catalog");const out=[];for(const s of stmts){const r=await s.execute(c);out.push({meta:{changes:r.rowCount??0}})}await c.query("COMMIT");return out}
  catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
 },
};
