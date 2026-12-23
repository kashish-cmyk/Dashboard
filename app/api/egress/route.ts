import {authenticate} from "../../../lib/aws-auth";
import {adminId} from "../../../lib/access";
import {verifyAwsEgress} from "../../../lib/iifl-gateway";
import {json} from "../../../lib/portfolio";
export const dynamic="force-dynamic";
export async function GET(req:Request){
  if(!await authenticate(req)||!adminId(req))return json({error:"Administrator access required."},403);
  try{
    const ipv4=await verifyAwsEgress();
    return json({ok:true,ipv4,brokerEnabled:process.env.IIFL_CONNECTIONS_ENABLED==="true"});
  }catch{return json({ok:false,error:"AWS fixed IPv4 verification failed. Broker requests are blocked."},503)}
}
