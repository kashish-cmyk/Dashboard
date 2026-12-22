import {db,now,today} from "./portfolio";
type Trade=Record<string,any>;
export type Evidence={title:string,publisher:string,url:string,publisherUrl:string|null,publishedAt:string|null,kind:"News"|"Analyst commentary candidate",retrievedAt:string};
export const DAYS=7;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
export function dayOffset(date:string,offset:number){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)}
export function isDate(date:unknown):date is string{if(typeof date!=="string"||!DATE.test(date))return false;try{return new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date}catch{return false}}
const months=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
// IIFL documented fillTimestamp is dd-MMM-yyyy HH:mm:ss; preserve original string.
export function executionTime(t:Trade,date:string):string|null{
 if(!["fillTimestamp","exchangeTradeTime","tradeTime"].includes(t.timeSource))return null;
 const raw=String(t.time||"").trim();
 let d:string, h:string;
 const match=raw.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
 if(match){const m=months.indexOf(match[2].toLowerCase());if(m<0)return null;d=match[3]+"-"+String(m+1).padStart(2,"0")+"-"+match[1].padStart(2,"0");h=match[4].padStart(2,"0")+":"+match[5]+":"+match[6]}
 else {const iso=raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/);if(!iso)return null;d=iso[1];h=iso[2];if(iso[3]){const ts=Date.parse(raw.replace(" ","T"));if(!Number.isFinite(ts))return null;const ist=new Date(ts+19800000).toISOString().slice(0,10);return ist===date?new Date(ts).toISOString():null}}
 if(!isDate(d)||d!==date||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(h))return null;
 const ts=Date.parse(d+"T"+h+"+05:30");return Number.isFinite(ts)?new Date(ts).toISOString():null;
}
function clean(v:unknown,n=200){return String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n)}
export function lookupName(t:Trade){
 const symbol=clean(t.symbol,100).replace(/-EQ$|-BE$/i,"");
 const name=clean(t.instrumentName,100);
 const underlying=clean(t.underlyingSymbol,80);
 let result=underlying||symbol;
 if(String(t.exchange).endsWith("FO")&&!underlying){
  // Use explicit underlying only, or the plain name preceding a recognizable contract date.
  const dated=name.match(/^(.+?)\s+\d{1,2}\s+[A-Za-z]{3}(?:\s+\d{4})?(?:\s|$)/);
  if(dated)result=dated[1];
  else {const contract=symbol.match(/^([A-Z][A-Z0-9&.-]*?)(?:\d{1,2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2,4})/i);if(contract)result=contract[1]}
 } else if(name&&!underlying&&/[A-Za-z]{3}/.test(name))result=name.replace(/\s+(?:LTD\.?|LIMITED)$/i,"");
 return result.replace(/[^\p{L}\p{N}&. -]/gu," ").replace(/\s+/g," ").trim().slice(0,80);
}
async function hash(s:string){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("")}
export async function captureSnapshot(u:string,slot:number,date:string,capturedAt:string,payload:Trade){
 if(!Array.isArray(payload.trades)||!isDate(date))return 0;
 const statements:ReturnType<ReturnType<typeof db>["prepare"]>[]=[];const occurrences=new Map<string,number>();
 for(const t of payload.trades){
  if(!t||typeof t!=="object")continue;
  const trade={symbol:clean(t.symbol,150),instrumentName:clean(t.instrumentName,150),underlyingSymbol:clean(t.underlyingSymbol,80),exchange:clean(t.exchange,20),side:clean(t.side,20),product:clean(t.product,30),quantity:typeof t.quantity==="number"?t.quantity:null,price:typeof t.price==="number"?t.price:null,time:clean(t.time,80),timeSource:clean(t.timeSource,30),tradeId:clean(t.tradeId,100),orderId:clean(t.orderId,100)};
  const lookup=lookupName(trade);const group=await hash(date+"|"+lookup.toUpperCase());
  const base=trade.tradeId?JSON.stringify([slot,date,trade.exchange,trade.tradeId,trade.orderId]):JSON.stringify([slot,date,trade.symbol,trade.exchange,trade.side,trade.product,trade.quantity,trade.price,trade.time,trade.orderId]);
  const repeat=occurrences.get(base)||0;occurrences.set(base,repeat+1);
  const key=await hash(base+(trade.tradeId?"":"|"+repeat));
  statements.push(db().prepare("INSERT INTO rationale_trades(owner,key,slot,date,symbol,lookup,group_key,trade,captured_at,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,key) DO NOTHING").bind(u,key,slot,date,trade.symbol||"(unknown)",lookup,group,JSON.stringify(trade),capturedAt,now()));
 }
 let inserted=0;for(let i=0;i<statements.length;i+=75){const result=await db().batch(statements.slice(i,i+75));inserted+=result.reduce((s,r)=>s+(r.meta.changes||0),0)}return inserted;
}
export async function captureSaved(u:string,from:string,to:string,slot=0){
 const rows=(await db().prepare("SELECT slot,date,captured_at,payload FROM snapshots WHERE owner=? AND date>=? AND date<=? AND (?=0 OR slot=?) ORDER BY date DESC LIMIT 200").bind(u,from,to,slot,slot).all<{slot:number,date:string,captured_at:string,payload:string}>()).results;
 let total=0;for(const row of rows)total+=await captureSnapshot(u,row.slot,row.date,row.captured_at,JSON.parse(row.payload));return total;
}
function decode(s:string){return s.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/,"$1").replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,m=>{const x=m.slice(1,-1);if(x==="amp")return "&";if(x==="quot")return '"';if(x==="apos")return "'";if(x==="lt")return "<";if(x==="gt")return ">";const n=x.startsWith("#x")?parseInt(x.slice(2),16):parseInt(x.slice(1),10);return Number.isFinite(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):""}).replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()}
function tag(s:string,n:string){const m=s.match(new RegExp("<"+n+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/"+n+">","i"));return m?decode(m[1]):""}
function link(s:string):string|null{try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null}catch{return null}}
export function parseNews(xml:string,from:string,to:string,fetchedAt:string):Evidence[]{
 const rows=xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi)||[];
 const found:Evidence[]=[];const seen=new Set<string>();
 for(const item of rows){const title=tag(item,"title").slice(0,500);const url=link(tag(item,"link"));const pub=tag(item,"pubDate");const ts=Date.parse(pub);if(!title||!url||!Number.isFinite(ts)||seen.has(url))continue;
 const date=new Date(ts+19800000).toISOString().slice(0,10);if(date<from||date>to)continue;
 const publisher=tag(item,"source").slice(0,160)||"Publisher not identified";
 const sourceAttr=item.match(/<source\s[^>]*?url=["']([^"']+)["']/i);
 const publisherUrl=sourceAttr?link(decode(sourceAttr[1])):null;
 const kind=/\b(analyst|brokerage|price target|target price|rating|upgrade|downgrade|recommendation|stock pick|buy call|sell call)\b/i.test(title)?"Analyst commentary candidate":"News";
 found.push({title,publisher,url,publisherUrl,publishedAt:new Date(ts).toISOString(),kind,retrievedAt:fetchedAt});seen.add(url);
 }
 return found.sort((a,b)=>String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0,40);
}
export async function searchGroup(u:string,group:{group_key:string,lookup:string,date:string}){
 const fetchedAt=now(),id=crypto.randomUUID();let status="No results",detail:string|null=null,items:Evidence[]=[];
 const from=dayOffset(group.date,-DAYS),to=group.date;
 if(!group.lookup||/^\d+$/.test(group.lookup)){status="Needs mapping";detail="Broker trade lacks a usable public instrument name."}
 else {try{
   const query=new URL("https://news.google.com/rss/search");query.searchParams.set("q",group.lookup+" (stock OR shares OR market OR earnings OR analyst OR brokerage OR recommendation) after:"+dayOffset(from,-1)+" before:"+dayOffset(to,1));query.searchParams.set("hl","en-IN");query.searchParams.set("gl","IN");query.searchParams.set("ceid","IN:en");
   const resp=await fetch(query.toString(),{headers:{"Accept":"application/rss+xml, application/xml, text/xml"},redirect:"error",signal:AbortSignal.timeout(9000)});
   if(!resp.ok)throw Error("Feed unavailable");
   const xml=(await resp.text()).slice(0,1500000);if(!/<(?:rss|channel)\b/i.test(xml))throw Error("Unexpected feed response");
   items=parseNews(xml,from,to,fetchedAt);status=items.length?"Evidence found":"No results";detail=items.length?null:"No dated headlines in the configured seven-day lookback. This does not establish that no public news existed.";
 }catch{status="Source unavailable";detail="The public news feed could not be retrieved. Retry or attach original evidence; no rationale has been inferred."}}
 await db().prepare("INSERT INTO rationale_searches(owner,id,group_key,lookup,date,status,items,fetched_at,detail) VALUES(?,?,?,?,?,?,?,?,?)").bind(u,id,group.group_key,group.lookup,group.date,status,JSON.stringify(items),fetchedAt,detail).run();return {status,items:items.length};
}
export async function processPending(u:string){const groups=(await db().prepare("SELECT t.group_key,t.lookup,t.date FROM rationale_trades t WHERE t.owner=? AND NOT EXISTS (SELECT 1 FROM rationale_searches r WHERE r.owner=t.owner AND r.group_key=t.group_key) GROUP BY t.group_key,t.lookup,t.date ORDER BY t.date DESC LIMIT 2").bind(u).all<{group_key:string,lookup:string,date:string}>()).results;
 const results=await Promise.all(groups.map(g=>searchGroup(u,g)));const pending=await db().prepare("SELECT count(DISTINCT group_key) AS count FROM rationale_trades t WHERE owner=? AND NOT EXISTS (SELECT 1 FROM rationale_searches r WHERE r.owner=t.owner AND r.group_key=t.group_key)").bind(u).first<{count:number}>();return {processed:results.length,pending:pending?.count||0,results};}
export function classify(items:Evidence[],time:string|null){const pre:Evidence[]=[],other:Evidence[]=[];for(const item of items){if(time&&item.publishedAt&&Date.parse(item.publishedAt)<Date.parse(time))pre.push(item);else other.push(item)}return {pre,other}}
