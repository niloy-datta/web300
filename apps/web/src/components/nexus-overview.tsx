"use client";
import {useCallback,useEffect,useState} from "react";
import {ExecutiveOverview} from "./executive-overview";
import {MyDay} from "./my-day";
import {expireWorkspaceSession} from "@/lib/session-client";
type Item=
{id:string;reference:string;title:string;context:string;status:string;owner:string;dueDate:string|null;url:string;stage:string};
type Alert=
{source:string;reference:string;title:string;dueDate:string;urgency:string;url:string};
export type Overview=
{asOfUtc:string;scope:string;metrics:
{key:string;label:string;value:number;href:string}[];priorities:Item[];approvals:Item[];shipments:Item[];pipeline:
{key:string;label:string;count:number;href:string}[];alerts:
{items:Alert[];overdue:number;dueToday:number;upcoming:number};orders?:Item[];activity?:Item[];workload?:
{username:string;open_tasks:number}[];logistics?:
{active:number;delayed:number;missingEta:number;openExceptions:number;exceptions:Item[]};offices?:
{reference:string;name:string;countryCode:string;city:string|null}[]};
export function NexusOverview({executive=false}:
{executive?:boolean})
{
 const [data,setData]=useState<Overview|null>(null),[error,setError]=useState("");
 const [loading,setLoading]=useState(true),[tick,setTick]=useState(0),[period,setPeriod]=useState("ALL");
 const refresh=useCallback(()=>
 {setLoading(true);setTick(v=>v+1);},[]);
 useEffect(()=>
 {
  const controller=new AbortController();
  fetch("/api/workspace-overview?scope="+(executive?"team":"personal"),{cache:"no-store",signal:controller.signal}).then(async r=>
  {
   if(r.status===401)
   {expireWorkspaceSession();return;}
   if(r.status===403)throw new Error("This overview requires management access. Your permitted workspaces remain available in the sidebar.");
   if(!r.ok)throw new Error("Workspace data is unavailable. Please retry.");
   const result=await r.json() as Overview;if(!controller.signal.aborted)
   {setData(result);setError("");}
  }).catch(e=>
  {if(!controller.signal.aborted)
  {setData(null);setError(e instanceof Error?e.message:"Workspace unavailable");}})
   .finally(()=>
   {if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[executive,tick]);
 if(executive)return <ExecutiveOverview data={data} error={error} loading={loading} period={period} setPeriod={setPeriod} onRefresh={refresh}/>;
 return <MyDay data={data} error={error} loading={loading} onRefresh={refresh}/>;
}
