"use client";
import {useState} from "react";
import {Download,RefreshCw} from "lucide-react";
import {exportReport,type ReportSheet} from "../lib/report-export";
export default function ReportButtons({title,getSheets,label}:{title:string,getSheets:()=>ReportSheet[]|Promise<ReportSheet[]>,label?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function run(format:"excel"|"pdf"){setBusy(true);setError("");try{const sheets=await getSheets();await exportReport(format,title,sheets)}catch(e){setError(e instanceof Error?e.message:"Export failed. Try again.")}finally{setBusy(false)}}
 return <div className="report-downloads">{label&&<span>{label}</span>}<button className="secondary" disabled={busy} onClick={()=>run("excel")} title="Download Excel workbook">{busy?<RefreshCw size={15} className="spin"/>:<Download size={15}/>} Excel</button><button className="secondary" disabled={busy} onClick={()=>run("pdf")} title="Download watermarked PDF">{<Download size={15}/>} PDF</button>{error&&<span className="loss" role="alert">{error}</span>}</div>
}
