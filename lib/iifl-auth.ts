// Use the callback registered with the developer app. IIFL documents redirecturl
// as an optional override, and its login frontend may treat a percent-encoded
// absolute override as a relative path on markets.iiflcapital.com.
export function iiflLoginUrl(appKey:string):string {
  const url=new URL("https://markets.iiflcapital.com/");
  url.searchParams.set("v","1");
  url.searchParams.set("appkey",appKey);
  return url.toString();
}

// The documented callback uses authCode/clientId, but the actual broker portal
// can return lowercase parameter names. Accept casing variants, not duplicates.
export function iiflCallbackFields(url:string):{code:string|null,clientId:string|null}{
  const p=new URL(url).searchParams;
  const unique=(name:string)=>{
    const matches=[...p.entries()].filter(([key])=>key.toLowerCase()===name).map(([,value])=>value);
    return matches.length===1&&matches[0]?matches[0]:null;
  };
  return {code:unique("authcode"),clientId:unique("clientid")};
}

// Classify only known failure categories. Never show a raw broker response:
// it could contain account identifiers, tokens, or other secrets.
export function iiflFailure(status:number,body:unknown):string{
  const raw=typeof body==="string"?body:body&&typeof body==="object"?JSON.stringify(body):"";
  const text=raw.slice(0,16000);
  if(/\bEC500\b/i.test(text)||/\bip(?:\s+address)?\b.{0,90}(?:not authorized|not allowed|not registered|not whitelisted|not mapped|invalid|mismatch|blocked|denied)/i.test(text)||/(?:unauthorized|unregistered|invalid|whitelist(?:ed)?|mismatch).{0,50}\bip(?:\s+address)?\b/i.test(text))return "IIFL rejected the server IP. Register the approved fixed outbound IP of the broker connection server, not your office or home IP.";
  if(/check\s*sum|checksum/i.test(text)&&/invalid|incorrect|mismatch|failed|not match/i.test(text))return "IIFL rejected the login checksum. Check that the app secret and client ID belong to the same developer application, then authorize again.";
  if(/auth(?:orization)?\s*code/i.test(text)&&/invalid|expired|incorrect|already used|not valid/i.test(text))return "IIFL rejected or expired the one-time authorization code. Begin a fresh authorization from Accounts.";
  if(status===401||status===403)return "IIFL denied the API request (HTTP "+status+"). Confirm the registered static IP, app permissions and credentials.";
  if(status===429)return "IIFL rate limit reached. Wait briefly and retry.";
  if(status>=500)return "IIFL service unavailable (HTTP "+status+"). Please try again later.";
  if(status<200||status>=300)return "IIFL API request failed (HTTP "+status+"). Verify broker API permissions.";
  return "IIFL did not issue a successful API response. Check the app key, app secret, client ID and registered server IP.";
}
