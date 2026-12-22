import {PGlite} from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import ts from "../node_modules/typescript/lib/typescript.js";
const root=path.resolve(import.meta.dirname,".."), db=new PGlite();
const migration=fs.readFileSync(path.join(root,"migrations","20261222000000_dashamlav_private.sql"),"utf8");
await db.exec("BEGIN;"+migration+"COMMIT; SET search_path=dashamlav_private,pg_catalog;");
console.log("PostgreSQL migration applies: PASS");
const code=fs.readFileSync(path.join(root,"lib/aws-db.ts"),"utf8");
const slice=code.slice(code.indexOf("export function translateSql"),code.indexOf("export class Statement"));
const js=ts.transpileModule(slice,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};new Function("exports",js)(exports);const {translateSql}=exports;
const files=["lib/portfolio.ts","lib/access.ts","lib/rationale.ts",...["portfolio","report-snapshots","viewer-permissions","rationales","rationale-attachment","iifl/callback"].map(r=>"app/api/"+r+"/route.ts")];
let pass=0,failed=0;
for(const file of files){
 const code=fs.readFileSync(path.join(root,file),"utf8"),sf=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true);
 const vars=new Map();
 function getString(n){if(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))return n.text;if(ts.isIdentifier(n))return vars.get(n.text);if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.PlusToken){const a=getString(n.left),b=getString(n.right);if(a!==undefined&&b!==undefined)return a+b}return undefined}
 const statements=[];
 function visit(n){
  if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer){const value=getString(n.initializer);if(value!==undefined)vars.set(n.name.text,value)}
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==="prepare"&&n.arguments.length){const sql=getString(n.arguments[0]);if(sql!==undefined)statements.push(sql);else console.log("Unresolved",file,n.arguments[0].getText(sf))}
  ts.forEachChild(n,visit);
 }visit(sf);
 for(const sql of statements){let pgsql=translateSql(sql),params=Array((sql.match(/\?/g)||[]).length).fill(null);
 // EXPLAIN plans all queries without executing mutations.
 try{await db.query("EXPLAIN "+pgsql,params);pass++}
 catch(e){failed++;console.log("FAIL",file,pgsql,e.message)}
 }
}
console.log({pass,failed});
if(failed)process.exit(1);
await db.close();
