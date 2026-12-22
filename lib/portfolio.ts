import {iiflFailure} from "./iifl-auth";
import {awsDb} from "./aws-db";
import {identityFor} from "./aws-auth";
export const API="https://api.iiflcapital.com/v1";
export const ORIGIN=(()=>{try{const u=new URL(process.env.DASHAMLAV_ORIGIN||process.env.RENDER_EXTERNAL_URL||"");return u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash?u.origin:""}catch{return ""}})();
export function db(){return awsDb}
export const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export const now=()=>new Date().toISOString();
export const validSlot=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=1;
export function json(data:unknown,status=200,extra:Record<string,string>={}){return Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}})}
export function owner(req:Request){return identityFor(req)?.id??null}
export function sameOrigin(req:Request){const origin=req.headers.get("origin");return Boolean(ORIGIN)&&origin===ORIGIN}
export type Account={owner:string,slot:number,label:string,client_id:string,app_key:string,app_secret:string,token:string|null,token_date:string|null,pending:string|null,pending_at:number|null,last_error:string|null,updated_at:string,archived_at:string|null};
export const getAccount=(u:string,s:number)=>db().prepare("SELECT * FROM accounts WHERE owner=? AND slot=? AND archived_at IS NULL").bind(u,s).first<Account>();
async function cryptoKey(){const raw=process.env.PORTFOLIO_ENCRYPTION_KEY;if(!raw||! /^[0-9a-f]{64}$/i.test(raw))throw new Error("Secure storage unavailable");return crypto.subtle.importKey("raw",Uint8Array.from(raw.match(/../g)!.map(x=>parseInt(x,16))),{name:"AES-GCM"},false,["encrypt","decrypt"])}
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a));
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export async function encrypt(value:string){const iv=crypto.getRandomValues(new Uint8Array(12));const enc=await crypto.subtle.encrypt({name:"AES-GCM",iv},await cryptoKey(),new TextEncoder().encode(value));return b64(iv)+"."+b64(new Uint8Array(enc))}
export async function decrypt(value:string){const [iv,data]=value.split(".");const out=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(iv)},await cryptoKey(),un64(data));return new TextDecoder().decode(out)}
const number=(x:any):number|null=>x===null||x===undefined||x===""||typeof x==="boolean"||!Number.isFinite(Number(x))?null:Number(x);
const multiply=(...v:(number|null)[])=>v.every(x=>x!==null)?(v as number[]).reduce((a,b)=>a*b,1):null;
export const sum=(v:(number|null)[])=>v.length===0?0:v.some(x=>x===null)?null:(v as number[]).reduce((a,b)=>a+b,0);
export class BrokerError extends Error{constructor(public kind:string){super(kind)}}
async function request(path:string,token?:string,body?:unknown){
  if(process.env.IIFL_CONNECTIONS_ENABLED!=="true")throw new BrokerError("IIFL connectivity is disabled until broker-approved fixed egress is configured.");
  let res:Response;
  try{res=await fetch(API+path,{method:body===undefined?"GET":"POST",headers:{"Accept":"application/json",...(body===undefined?{}:{"Content-Type":"application/json"}),...(token?{"Authorization":"Bearer "+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(16000)})}catch{throw new BrokerError("Could not reach IIFL API from the dashboard server. Verify server connectivity and static IP requirements.")}
  let j:any=null;
  const raw=await res.text();try{j=JSON.parse(raw)}catch{}
  if(!res.ok||!j||j.status!=="Ok")throw new BrokerError(iiflFailure(res.status,j??raw));
  return j;
}
export async function exchange(a:Account,code:string,clientId:string){
  const secret=await decrypt(a.app_secret);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(clientId+code+secret));
  const checkSum=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  const result=await request("/getusersession",undefined,{checkSum});
  if(typeof result.userSession!=="string"||result.userSession.length<10)throw new BrokerError("No session returned");
  return result.userSession as string;
}
function rowList(v:any){if(!Array.isArray(v))throw new BrokerError("Unexpected broker response");return v}
function safeText(x:any){return typeof x==="string"||typeof x==="number"?String(x):""}
export function normalizeTrade(t:any){const timeSource=t.fillTimestamp?"fillTimestamp":t.exchangeTradeTime?"exchangeTradeTime":t.tradeTime?"tradeTime":t.exchangeTime?"exchangeTime":t.requestTime?"requestTime":"";return {symbol:safeText(t.tradingSymbol||t.formattedInstrumentName||t.instrumentId),instrumentName:safeText(t.formattedInstrumentName),underlyingSymbol:safeText(t.underlyingSymbol),instrumentId:safeText(t.instrumentId),exchange:safeText(t.exchange),side:safeText(t.transactionType),product:safeText(t.product),quantity:number(t.filledQuantity??t.tradedQuantity??t.tradeQuantity??t.quantity),price:number(t.tradedPrice??t.tradePrice??t.price),time:safeText(timeSource?t[timeSource]:""),timeSource,tradeId:safeText(t.exchangeTradeId??t.tradeId),orderId:safeText(t.brokerOrderId)}}
function normalizeOrder(t:any){return {symbol:safeText(t.tradingSymbol||t.formattedInstrumentName||t.instrumentId),exchange:safeText(t.exchange),side:safeText(t.transactionType),product:safeText(t.product),quantity:number(t.quantity),price:number(t.price),status:safeText(t.orderStatus??t.status),time:safeText(t.requestTime),orderId:safeText(t.brokerOrderId)}}
export async function sync(a:Account){
  if(!a.token||a.token_date!==today())throw new BrokerError("Daily IIFL login required");
  const tok=await decrypt(a.token);
  const results=await Promise.allSettled(["/holdings","/positions","/trades","/limits","/orders"].map(p=>request(p,tok)));
  const errors:string[]=[];
  const names=["Holdings","Positions","Trades","Limits","Orders"];
  const vals=results.map((x,i)=>{if(x.status==="fulfilled")return x.value.result;errors.push(names[i]+": "+(x.reason instanceof BrokerError?x.reason.kind:"Connection unavailable"));return null});
  if(results.every(x=>x.status==="rejected")){const failures=results.map(x=>x.status==="rejected"&&x.reason instanceof BrokerError?x.reason.kind:"").filter(Boolean);throw new BrokerError(failures.find(x=>x.includes("rejected the server IP"))||failures.find(x=>x.includes("denied the API request"))||failures[0]||"Broker unavailable; check API access and try again")}
  const parseRows=(v:any,n:string)=>{if(v===null)return null;try{return rowList(v)}catch{errors.push(n+": Unexpected broker response");return null}};
  const hs=parseRows(vals[0],"Holdings"),ps=parseRows(vals[1],"Positions"),ts=parseRows(vals[2],"Trades"),os=parseRows(vals[4],"Orders");
  const quotes=new Map<string,number>();
  const reqs=new Map<string,{exchange:string,instrumentId:string}>();
  for(const h of hs||[]){const exchange=h.nseInstrumentId?"NSEEQ":"BSEEQ";const instrumentId=safeText(h.nseInstrumentId||h.bseInstrumentId);if(instrumentId)reqs.set(exchange+":"+instrumentId,{exchange,instrumentId})}
  for(const p of ps||[]){const exchange=safeText(p.exchange),instrumentId=safeText(p.instrumentId);if(exchange&&instrumentId)reqs.set(exchange+":"+instrumentId,{exchange,instrumentId})}
  const instruments=Array.from(reqs.values());
  for(let i=0;i<instruments.length;i+=100){try{const q=await request("/marketdata/marketquotes",tok,instruments.slice(i,i+100));for(const x of rowList(q.result)){const ltp=number(x.ltp);if(ltp!==null&&ltp>0)quotes.set(x.exchange+":"+x.instrumentId,ltp)}}catch{errors.push("Market quotes unavailable for some instruments");break}}
  const holdings=hs?.map(h=>{const exchange=h.nseInstrumentId?"NSEEQ":"BSEEQ",instrumentId=safeText(h.nseInstrumentId||h.bseInstrumentId),qty=number(h.totalQuantity),avg=number(h.averageTradedPrice),quote=quotes.get(exchange+":"+instrumentId)??null,close=number(h.previousDayClose),price=quote??close,invested=multiply(qty,avg),value=multiply(qty,price);return {symbol:safeText(h.nseTradingSymbol||h.bseTradingSymbol||h.formattedInstrumentName),name:safeText(h.formattedInstrumentName),isin:safeText(h.isin),exchange,product:safeText(h.product),qty,avg,price,previousClose:close,dayChangePct:quote!==null&&close!==null&&close>0?(quote/close-1)*100:null,priceSource:quote!==null?"LTP":close!==null?"Previous close":"Unavailable",invested,value,pnl:invested!==null&&value!==null?value-invested:null,collateral:number(h.collateralQuantity),t1:number(h.t1Quantity)} })??null;
  const positions=ps?.map(p=>{const exchange=safeText(p.exchange),instrumentId=safeText(p.instrumentId),qty=number(p.netQuantity),avg=number(p.netAveragePrice),quote=quotes.get(exchange+":"+instrumentId)??null,close=number(p.previousDayClose),price=quote??close,multiplier=number(p.multiplier),realized=number(p.realizedPnl??p.realizedPNL),unrealized=qty===0?0:avg!==null&&avg>0&&price!==null?multiply(qty,price-avg,multiplier):null;return {symbol:safeText(p.tradingSymbol||p.formattedInstrumentName),name:safeText(p.formattedInstrumentName),exchange,product:safeText(p.product),qty,avg,price,priceSource:quote!==null?"LTP":close!==null?"Previous close":"Unavailable",realized,unrealized,lotSize:number(p.lotSize),multiplier} })??null;
  const l=vals[3]&&typeof vals[3]==="object"&&!Array.isArray(vals[3])?vals[3]:null;const limits=l?Object.fromEntries(["tradingLimit","openingCashLimit","intradayPayin","collateralMargin","creditForSell","adhocMargin","utilizedMargin","blockedForPayout","utilizedSpanMargin","utilizedExposureMargin"].map(k=>[k,number(l[k])])):null;
  const payload={holdings,positions,trades:ts?.map(normalizeTrade)??null,orders:os?.map(normalizeOrder)??null,limits,errors,metrics:{holdingsValue:holdings?sum(holdings.map(h=>h.value)):null,holdingsCost:holdings?sum(holdings.map(h=>h.invested)):null,holdingsPnl:holdings?sum(holdings.map(h=>h.pnl)):null,available:limits?.tradingLimit??null,margin:limits?.utilizedMargin??null,foRealized:positions?sum(positions.filter(p=>p.exchange.endsWith("FO")).map(p=>p.realized)):null,foUnrealized:positions?sum(positions.filter(p=>p.exchange.endsWith("FO")).map(p=>p.unrealized)):null}};
  const capturedAt=now();
  // Never replace valid earlier sections with a failed fetch on the same day.
  const existing=await db().prepare("SELECT payload FROM snapshots WHERE owner=? AND slot=? AND date=?").bind(a.owner,a.slot,today()).first<{payload:string}>();
  if(existing){const prev=JSON.parse(existing.payload);for(const k of ["holdings","positions","trades","orders","limits"] as const){if(payload[k]===null&&prev[k]!==null){(payload as any)[k]=prev[k];errors.push(k+" retained from earlier capture")}}for(const k of Object.keys(payload.metrics) as (keyof typeof payload.metrics)[]){if(payload.metrics[k]===null&&prev.metrics?.[k]!=null)payload.metrics[k]=prev.metrics[k]}}
  // Refuse to write a snapshot after the account was disconnected or reconfigured during a request.
  const current=await getAccount(a.owner,a.slot);if(!current||current.token!==a.token)throw new BrokerError("Account changed; refresh again");
  await db().batch([db().prepare("INSERT INTO snapshots(owner,slot,date,captured_at,payload) VALUES (?,?,?,?,?) ON CONFLICT(owner,slot,date) DO UPDATE SET captured_at=excluded.captured_at,payload=excluded.payload").bind(a.owner,a.slot,today(),capturedAt,JSON.stringify(payload)),db().prepare("UPDATE accounts SET last_error=? WHERE owner=? AND slot=? AND archived_at IS NULL").bind(errors.length?errors.join("; ").slice(0,500):null,a.owner,a.slot)]);
  return {capturedAt,errors};
}
export async function safeSync(a:Account){try{return {slot:a.slot,ok:true,...await sync(a)}}catch(e){const error=e instanceof BrokerError?e.kind:"Unable to refresh; verify IIFL API permissions and retry";await db().prepare("UPDATE accounts SET last_error=? WHERE owner=? AND slot=? AND archived_at IS NULL AND token IS ?").bind(error,a.owner,a.slot,a.token).run();return {slot:a.slot,ok:false,error}}}
