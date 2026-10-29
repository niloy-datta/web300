"use client";
import Link from "next/link";
import {FormEvent,useEffect,useState} from "react";

const base="/api/enterprise/mail";

type Access=
{canMonitor:boolean;canConfigure:boolean;canManageTeam:boolean;ownedMailboxes:number;ownerViewEnabled:boolean};
type OwnedMailbox=
{id:string;address:string;display_name:string;last_success_at:string|null;last_sync_status:string;
  message_count:number;sent_count:number;received_count:number;checked_count:number;unchecked_count:number};
type Item=
{id:string;mailbox_address:string;direction:"INBOUND"|"OUTBOUND";sender:string|null;recipients:string|null;
  subject:string|null;sent_at:string|null;checked_by_it:boolean;first_checked_at:string|null};
type Page=
{items:Item[];page:number;size:number;total:number};
type Filters=
{mailboxId:string;direction:string;viewed:string;q:string};

async function call<T>(path:string):Promise<T>
{
  const response=await fetch(base+path,{cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(typeof data.message==="string"?data.message:`Request failed (${response.status})`);
  return data as T;
}

function when(value:string|null)
{
  return value?new Date(value).toLocaleString():"—";
}

const emptyFilters:Filters={mailboxId:"",direction:"",viewed:"",q:""};

/**
 * Owner self view: the signed-in staff member's own company mailboxes and whether IT has checked each
 * message. Read-only. Opening this page never records an IT view.
 */
export function MyMailDesk()
{
  const [access,setAccess]=useState<Access|null>(null);
  const [mailboxes,setMailboxes]=useState<OwnedMailbox[]>([]);
  const [draft,setDraft]=useState<Filters>(emptyFilters);
  const [applied,setApplied]=useState<Filters>(emptyFilters);
  const [page,setPage]=useState(0);
  const [result,setResult]=useState<Page|null>(null);
  const [error,setError]=useState("");

  useEffect(()=>
  {
    let alive=true;
    (async()=>
    {
      try
      {
        const a=await call<Access>("/access");
        const m=a.ownerViewEnabled?await call<OwnedMailbox[]>("/my/mailboxes"):[];
        if(alive)
        {setAccess(a);setMailboxes(m);}
      }catch(e)
      {
        if(alive)setError(e instanceof Error?e.message:"Something went wrong.");
      }
    })();
    return()=>
    {alive=false;};
  },[]);

  useEffect(()=>
  {
    if(!access || !access.ownerViewEnabled || access.ownedMailboxes===0)return;
    let alive=true;
    (async()=>
    {
      const qs=new URLSearchParams({page:String(page),size:"25"});
      for(const [key,value] of Object.entries(applied)) if(value) qs.set(key,value);
      try
      {
        const data=await call<Page>(`/my/messages?${qs}`);
        if(alive)setResult(data);
      }catch(e)
      {
        if(alive)setError(e instanceof Error?e.message:"Something went wrong.");
      }
    })();
    return()=>
    {alive=false;};
  },[access,applied,page]);

  function applyFilters(event:FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setPage(0);
    setApplied(draft);
  }

  if(!access)
  {
    return error
      ? <main className="mi-wrap"><p role="alert" className="surface" style={{padding:"12px 16px",color:"#a33"}}>{error}</p></main>
      : <main className="mi-wrap" aria-busy="true"/>;
  }

  const totals=mailboxes.reduce((sum,m)=>({
    sent:sum.sent+Number(m.sent_count),received:sum.received+Number(m.received_count),
    checked:sum.checked+Number(m.checked_count),unchecked:sum.unchecked+Number(m.unchecked_count)
  }),{sent:0,received:0,checked:0,unchecked:0});
  const totalPages=result?Math.max(1,Math.ceil(result.total/result.size)):1;

  return(
    <main className="mi-wrap">
      <header className="mi-head">
        <div>
          <p className="muted" style={{margin:0}}>Workspace</p>
          <h1>My mail</h1>
        </div>
        {access.canMonitor && (
          <div className="mi-actions"><Link href="/workspace/mail-intelligence" className="button">Open IT mail monitoring</Link></div>
        )}
      </header>

      <p className="mi-banner">
        Your company mailbox is monitored by the IT team. Here you can see each sent and received message and whether IT has checked it.
        This page is read-only and does not change anything in your mailbox.
      </p>

      {error && <p role="alert" className="surface" style={{padding:"12px 16px",color:"#a33"}}>{error}</p>}

      {!access.ownerViewEnabled ? (
        <section className="surface" style={{padding:24}}>
          <h2 style={{margin:0,fontSize:17}}>Personal mail view is not enabled yet</h2>
          <p className="muted">Company mail is monitored by the IT team. Staff access to their own mail in Ops will be added later.</p>
        </section>
      ) : access.ownedMailboxes===0 ? (
        <section className="surface" style={{padding:24}}>
          <h2 style={{margin:0,fontSize:17}}>No mailbox linked to your account</h2>
          <p className="muted">Ask the IT team to link your company email address to your account. After that you can also sign in with your company email.</p>
        </section>
      ) : (
        <>
          <section className="mi-metrics" aria-label="My mail summary">
            <Metric label="My mailboxes" value={mailboxes.length}/>
            <Metric label="Sent" value={totals.sent}/>
            <Metric label="Received" value={totals.received}/>
            <Metric label="Checked by IT" value={totals.checked}/>
            <Metric label="Not checked yet" value={totals.unchecked}/>
          </section>

          <section className="surface" aria-label="My messages">
            <form className="mi-filters" onSubmit={applyFilters}>
              <label>Search (sender, recipient, subject)<input value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})} maxLength={200}/></label>
              {mailboxes.length>1 && (
                <label>Mailbox
                  <select value={draft.mailboxId} onChange={e=>setDraft({...draft,mailboxId:e.target.value})}>
                    <option value="">All my mailboxes</option>
                    {mailboxes.map(m=><option key={m.id} value={m.id}>{m.address}</option>)}
                  </select>
                </label>
              )}
              <label>Direction
                <select value={draft.direction} onChange={e=>setDraft({...draft,direction:e.target.value})}>
                  <option value="">Sent and received</option>
                  <option value="OUTBOUND">Sent</option>
                  <option value="INBOUND">Received</option>
                </select>
              </label>
              <label>IT check
                <select value={draft.viewed} onChange={e=>setDraft({...draft,viewed:e.target.value})}>
                  <option value="">Any</option>
                  <option value="yes">Checked by IT</option>
                  <option value="no">Not checked yet</option>
                </select>
              </label>
              <div className="mi-actions"><button type="submit">Apply filters</button></div>
            </form>
            <div className="mi-table-wrap">
              <table className="mi-table">
                <thead><tr><th>Sent</th><th>Direction</th><th>Mailbox</th><th>From</th><th>To</th><th>Subject</th><th>IT check</th></tr></thead>
                <tbody>
                  {(result?.items ?? []).map(item=>(
                    <tr key={item.id}>
                      <td>{when(item.sent_at)}</td>
                      <td>{item.direction==="OUTBOUND"?"Sent":"Received"}</td>
                      <td>{item.mailbox_address}</td>
                      <td>{item.sender ?? "—"}</td>
                      <td>{item.recipients ?? "—"}</td>
                      <td>{item.subject ?? "(no subject)"}</td>
                      <td>
                        <span className={`mi-pill ${item.checked_by_it?"seen":"new"}`}>{item.checked_by_it?"Checked":"Not checked"}</span>
                        {item.checked_by_it && <div className="muted">{when(item.first_checked_at)}</div>}
                      </td>
                    </tr>
                  ))}
                  {result && result.items.length===0 && <tr><td colSpan={7} className="muted">No messages match these filters.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>{result?.total ?? 0} message(s) · page {page+1} of {totalPages}</span>
              <span className="mi-actions">
                <button type="button" className="ghost" disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}>Previous</button>
                <button type="button" className="ghost" disabled={page+1>=totalPages} onClick={()=>setPage(p=>p+1)}>Next</button>
              </span>
            </div>
          </section>

          <section className="surface" aria-label="Mailbox sync">
            <div className="mi-table-wrap">
              <table className="mi-table">
                <thead><tr><th>Mailbox</th><th>Last synced</th><th>Status</th></tr></thead>
                <tbody>
                  {mailboxes.map(m=>(
                    <tr key={m.id}>
                      <td>{m.address}<div className="muted">{m.display_name}</div></td>
                      <td>{when(m.last_success_at)}</td>
                      <td><span className={`mi-pill ${m.last_sync_status==="FAILED"?"new":"seen"}`}>{m.last_sync_status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function Metric({label,value}:
{label:string;value:number})
{
  return(
    <section className="surface mi-metric" aria-label={label}>
      <span className="muted">{label}</span>
      <strong>{value}</strong>
    </section>
  );
}
