import "server-only";
import { createDatabaseConnector } from "@aws-amplifygen3/db-js";
import pg from "pg";
type Executor = Pick<pg.Pool,"query"> | pg.PoolClient;
let poolPromise: Promise<pg.Pool> | undefined;
function getPool(){
 if(!poolPromise) poolPromise=(async()=>{
  const cfg=await createDatabaseConnector().pgConfig();
  return new pg.Pool({...cfg,options:"-c search_path=dashamlav_private,pg_catalog",max:4,idleTimeoutMillis:15000,connectionTimeoutMillis:15000,maxLifetimeSeconds:3000,types:{getTypeParser:(oid,format)=>oid===20?(v:string)=>Number(v):pg.types.getTypeParser(oid,format)}});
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
  const q=executor??await getPool();
  return q.query(translateSql(this.sql),this.args);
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
  try{await c.query("BEGIN");const out=[];for(const s of stmts){const r=await s.execute(c);out.push({meta:{changes:r.rowCount??0}})}await c.query("COMMIT");return out}
  catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}
 },
};
