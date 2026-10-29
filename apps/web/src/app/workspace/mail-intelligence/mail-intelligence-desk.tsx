"use client";
import {FormEvent,useEffect,useState} from "react";

const base="/api/enterprise/mail";

type Overview=
{mailboxes:number;sent:number;received:number;notViewed:number;viewed:number;syncFailures:number;deliveryNotices:number;lastSuccessfulSyncAt:string|null;deliveryStatusAvailable:boolean};
type Mailbox=
{id:string;address:string;display_name:string;enabled:boolean;owner_username:string|null;last_attempt_at:string|null;last_success_at:string|null;last_sync_status:string;last_sync_error:string|null;message_count:number;sent_count:number;received_count:number;not_viewed_count:number;not_viewed_by_me_count:number};
type ConnectionResult=
{ok:boolean;code:string;message:string|null;folders:string[]};
type Item=
{id:string;mailbox_address:string;direction:"INBOUND"|"OUTBOUND";folder:string;sender:string|null;recipients:string|null;cc:string|null;subject:string|null;sent_at:string|null;synced_at:string;viewed_by_it:boolean;viewer_count:number;delivery_notice:boolean};
type Page=
{items:Item[];page:number;size:number;total:number};
type Viewer=
{username:string;first_viewed_at:string;last_viewed_at:string;view_count:number};
type Detail=Item &
{viewers:Viewer[];viewedByMe:boolean;contentRetrieval?:string;message_id_header:string|null};
type Attachment=
{filename:string|null;contentType:string;sizeBytes:number};
type Content=
{text:string|null;htmlOnly:boolean;truncated:boolean;attachments:Attachment[];htmlRendered:boolean;externalContentLoaded:boolean};
type ContentState=
{status:"idle"|"loading"|"ready"|"error";data?:Content;error?:string};
type AuditRow=
{actor:string;viewed_at:string;subject:string|null;direction:string;mailbox_address:string};
type Filters=
{mailboxId:string;direction:string;viewed:string;q:string;from:string;to:string};
type Tab="overview"|"activity"|"mailboxes"|"team"|"audit";
type Access=
{canMonitor:boolean;canConfigure:boolean;canManageTeam:boolean;ownedMailboxes:number};
type TeamMember=
{staff_id:string;username:string;role:string;enabled:boolean;granted_by:string;created_at:string;implicit:boolean};

class Forbidden extends Error
{}

async function call<T>(path:string,init?:RequestInit):Promise<T>
{
  const response=await fetch(base+path,{...init,cache:"no-store",headers:{"content-type":"application/json"}});
  if(response.status===403) throw new Forbidden();
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(typeof data.message==="string"?data.message:`Request failed (${response.status})`);
  return data as T;
}


function message(error:unknown)
{
  if(error instanceof Forbidden) return "You do not have permission for this action.";
  return error instanceof Error?error.message:"Something went wrong. Please try again.";
}

function sizeLabel(bytes:number)
{
  if(bytes<0) return "size unknown";
  if(bytes<1024) return `${bytes} B`;
  if(bytes<1024*1024) return `${(bytes/1024).toFixed(1)} KB`;
  return `${(bytes/(1024*1024)).toFixed(1)} MB`;
}

function when(value:string|null)
{
  return value?new Date(value).toLocaleString():"—";
}

const emptyFilters:Filters={mailboxId:"",direction:"",viewed:"",q:"",from:"",to:""};

export function MailIntelligenceDesk()
{
  const [tab,setTab]=useState<Tab>("overview");
  const [restricted,setRestricted]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const [overview,setOverview]=useState<Overview|null>(null);
  const [mailboxes,setMailboxes]=useState<Mailbox[]>([]);
  const [draft,setDraft]=useState<Filters>(emptyFilters);
  const [applied,setApplied]=useState<Filters>(emptyFilters);
  const [page,setPage]=useState(0);
  const [result,setResult]=useState<Page|null>(null);
  const [selected,setSelected]=useState<Detail|null>(null);
  const [audit,setAudit]=useState<AuditRow[]>([]);
  const [form,setForm]=useState({address:"",displayName:"",authorizationCode:"",ownerUsername:""});
  const [access,setAccess]=useState<Access|null>(null);
  const [team,setTeam]=useState<TeamMember[]>([]);
  const [newMember,setNewMember]=useState("");
  const [owners,setOwners]=useState<Record<string,string>>({});
  const [content,setContent]=useState<ContentState>({status:"idle"});
  const [connections,setConnections]=useState<Record<string,ConnectionResult>>({});


  useEffect(()=>
  {
    let alive=true;
    (async()=>
    {
      try
      {
        const [o,m,a]=await Promise.all([call<Overview>("/overview"),call<Mailbox[]>("/mailboxes"),call<Access>("/access")]);
        if(alive)
        {setOverview(o);setMailboxes(m);setAccess(a);}
      }catch(e)
      {
        if(!alive)return;
        if(e instanceof Forbidden)setRestricted(true);
        else setError(message(e));
      }
    })();
    return()=>
    {alive=false;};
  },[reload]);


  useEffect(()=>
  {
    let alive=true;
    (async()=>
    {
      const qs=new URLSearchParams({page:String(page),size:"25"});
      for(const [key,value] of Object.entries(applied)) if(value) qs.set(key,value);
      try
      {
        const data=await call<Page>(`/messages?${qs}`);
        if(alive)setResult(data);
      }catch(e)
      {
        if(!alive)return;
        if(e instanceof Forbidden)setRestricted(true);
        else setError(message(e));
      }
    })();
    return()=>
    {alive=false;};
  },[applied,page,reload]);


  useEffect(()=>
  {
    if(tab!=="audit")return;
    let alive=true;
    (async()=>
    {
      try
      {
        const rows=await call<AuditRow[]>("/audit?limit=100");
        if(alive)setAudit(rows);
      }catch(e)
      {
        if(!alive)return;
        if(e instanceof Forbidden)setRestricted(true);
        else setError(message(e));
      }
    })();
    return()=>
    {alive=false;};
  },[tab,reload]);


  useEffect(()=>
  {
    if(tab!=="team")return;
    let alive=true;
    (async()=>
    {
      try
      {
        const rows=await call<TeamMember[]>("/team");
        if(alive)setTeam(rows);
      }catch(e)
      {
        if(alive)setError(message(e));
      }
    })();
    return()=>
    {alive=false;};
  },[tab,reload]);

  async function addMember(event:FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try
    {
      setTeam(await call<TeamMember[]>("/team",{method:"POST",body:JSON.stringify({username:newMember.trim()})}));
      setNewMember("");
      setNotice("Added to the IT team. They can now monitor every mailbox.");
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  async function removeMember(member:TeamMember)
  {
    if(!window.confirm(`Remove ${member.username} from the IT team? They will stop seeing all mailboxes.`))return;
    setBusy(true);
    setError("");
    setNotice("");
    try
    {
      setTeam(await call<TeamMember[]>(`/team/${member.staff_id}`,{method:"DELETE"}));
      setNotice(`${member.username} removed from the IT team.`);
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  async function saveOwner(mailbox:Mailbox)
  {
    setBusy(true);
    setError("");
    setNotice("");
    try
    {
      const username=(owners[mailbox.id] ?? mailbox.owner_username ?? "").trim();
      await call<Mailbox>(`/mailboxes/${mailbox.id}/owner`,{method:"PUT",body:JSON.stringify({username})});
      setNotice(username
        ? `${mailbox.address} is now linked to ${username}. They can sign in with this address and see their own mail status.`
        : `Owner removed from ${mailbox.address}.`);
      setReload(n=>n+1);
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  async function openMessage(id:string)
  {
    setBusy(true);
    setError("");
    setContent({status:"loading"});
    try
    {

      setSelected(await call<Detail>(`/messages/${id}/views`,{method:"POST"}));
      setReload(n=>n+1);
    }catch(e)
    {
      setError(message(e));
      setContent({status:"idle"});
      setBusy(false);
      return;
    }
    setBusy(false);

    try
    {
      setContent({status:"ready",data:await call<Content>(`/messages/${id}/content`)});
    }catch(e)
    {
      setContent({status:"error",error:message(e)});
    }
  }

  async function syncMailbox(id:string)
  {
    setBusy(true);
    setError("");
    setNotice("");
    try
    {
      const outcome=await call<
      {status:string;newMessages:number;error:string|null}>(`/mailboxes/${id}/sync`,{method:"POST"});
      setNotice(outcome.status==="OK"
        ? `Sync complete: ${outcome.newMessages} new message(s).`
        : `Sync failed: ${outcome.error ?? "unknown error"}`);
      setReload(n=>n+1);
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  // Read-only provider check: authenticates and lists folders. Changes no mailbox state.
  async function testMailbox(id:string)
  {
    setBusy(true);
    setError("");
    try
    {
      const result=await call<ConnectionResult>(`/mailboxes/${id}/test-connection`,{method:"POST"});
      setConnections(prev=>({...prev,[id]:result}));
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  async function registerMailbox(event:FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try
    {
      const body={...form,ownerUsername:form.ownerUsername.trim()||undefined};
      await call<Mailbox>("/mailboxes",{method:"POST",body:JSON.stringify(body)});
      setForm({address:"",displayName:"",authorizationCode:"",ownerUsername:""});
      setNotice("Mailbox registered for metadata monitoring.");
      setReload(n=>n+1);
    }catch(e)
    {
      setError(message(e));
    }finally
    {
      setBusy(false);
    }
  }

  function applyFilters(event:FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setPage(0);
    setApplied(draft);
  }

  function setDirection(direction:string)
  {
    const next={...applied,direction};
    setDraft(next);
    setApplied(next);
    setPage(0);
  }

  // Non-authorized staff get a neutral message only. Nothing here reveals that mail monitoring exists.
  if(restricted)
  {
    return(
      <main className="mi-wrap">
        <section className="surface" style={{padding:24}}>
          <h1 style={{margin:0,fontSize:20}}>Page not available</h1>
          <p className="muted">This page is not available for your account.</p>
        </section>
      </main>
    );
  }


  if(!overview)
  {
    return error
      ? <main className="mi-wrap"><p role="alert" className="surface" style={{padding:"12px 16px",color:"#a33"}}>{error}</p></main>
      : <main className="mi-wrap" aria-busy="true"/>;
  }

  const totalPages=result?Math.max(1,Math.ceil(result.total/result.size)):1;

  return(
    <main className="mi-wrap">
      <header className="mi-head">
        <div>
          <p className="muted" style={{margin:0}}>IT Workspace</p>
          <h1>Mail Intelligence</h1>
        </div>
        <nav className="mi-tabs" aria-label="Mail Intelligence sections">
          {([["overview","Overview"],["activity","All Mail Activity"],["mailboxes","Mailboxes & Sync"],["team","IT Team"],["audit","IT Activity Audit"]] as const).map(([key,label])=>(
            <button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>
          ))}
        </nav>
      </header>

      <p className="mi-banner">
        Read-only monitoring. Opening a message records a local IT view and never changes read or unread status on the mail server.
        Previews are plain text only: HTML is not rendered, external images are not loaded, and attachments are listed but cannot be downloaded.
      </p>

      {error && <p role="alert" className="surface" style={{padding:"12px 16px",color:"#a33"}}>{error}</p>}
      {notice && <p role="status" className="surface" style={{padding:"12px 16px"}}>{notice}</p>}

      {tab==="overview" && (
        <section className="mi-metrics" aria-label="Overview metrics">
          <Metric label="Monitored mailboxes" value={overview?.mailboxes}/>
          <Metric label="Sent messages" value={overview?.sent}/>
          <Metric label="Received messages" value={overview?.received}/>
          <Metric label="Not viewed by IT" value={overview?.notViewed}/>
          <Metric label="Viewed by IT" value={overview?.viewed}/>
          <Metric label="Sync failures" value={overview?.syncFailures}/>
          <Metric label="Bounce notices received" value={overview?.deliveryNotices}/>
          <section className="surface mi-metric" aria-label="Last successful sync">
            <span className="muted">Last successful sync</span>
            <strong style={{fontSize:16}}>{when(overview?.lastSuccessfulSyncAt ?? null)}</strong>
          </section>
          <section className="surface mi-metric" aria-label="Delivery status">
            <span className="muted">Delivery and bounce events</span>
            <strong style={{fontSize:16}}>Not available yet</strong>
          </section>
        </section>
      )}

      {(tab==="activity") && (
        <div className={`mi-two${selected?" with-detail":""}`}>
          <section className="surface" aria-label="Mail activity">
            <div className="mi-tabs" style={{padding:"16px 18px 0"}}>
              {([["","All"],["OUTBOUND","Sent monitoring"],["INBOUND","Received monitoring"]] as const).map(([value,label])=>(
                <button key={label} type="button" aria-pressed={applied.direction===value} onClick={()=>setDirection(value)}>{label}</button>
              ))}
            </div>
            <form className="mi-filters" onSubmit={applyFilters}>
              <label>Search (sender, recipient, subject)<input value={draft.q} onChange={e=>setDraft({...draft,q:e.target.value})} maxLength={200}/></label>
              <label>Mailbox
                <select value={draft.mailboxId} onChange={e=>setDraft({...draft,mailboxId:e.target.value})}>
                  <option value="">All authorized</option>
                  {mailboxes.map(m=><option key={m.id} value={m.id}>{m.address}</option>)}
                </select>
              </label>
              <label>IT viewing
                <select value={draft.viewed} onChange={e=>setDraft({...draft,viewed:e.target.value})}>
                  <option value="">Any</option>
                  <option value="not">Not viewed by IT (any member)</option>
                  <option value="viewed">Viewed by IT (any member)</option>
                  <option value="notMine">Not viewed by me</option>
                  <option value="mine">Viewed by me</option>
                </select>
              </label>
              <label>From<input type="date" value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
              <label>To<input type="date" value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
              <div className="mi-actions"><button type="submit">Apply filters</button></div>
            </form>
            <div className="mi-table-wrap">
              <table className="mi-table">
                <thead>
                  <tr><th>Sent</th><th>Direction</th><th>Company mailbox</th><th>Sender</th><th>Recipient</th><th>Subject</th><th>IT status</th></tr>
                </thead>
                <tbody>
                  {(result?.items ?? []).map(item=>(
                    <tr key={item.id} tabIndex={0} aria-selected={selected?.id===item.id}
                      onClick={()=>openMessage(item.id)}
                      onKeyDown={e=>
                      {if(e.key==="Enter")openMessage(item.id);}}>
                      <td>{when(item.sent_at)}</td>
                      <td>{item.direction==="OUTBOUND"?"Outgoing":"Incoming"}</td>
                      <td>{item.mailbox_address}</td>
                      <td>{item.sender ?? "—"}</td>
                      <td>{item.recipients ?? "—"}</td>
                      <td>
                        {item.subject ?? "(no subject)"}
                        {item.delivery_notice && <> <span className="mi-pill new" title="A bounce notice was received for this mail. This is not a per-message delivery status.">Bounce notice</span></>}
                      </td>
                      <td><span className={`mi-pill ${item.viewed_by_it?"seen":"new"}`}>{item.viewed_by_it?`Viewed (${item.viewer_count})`:"Not viewed"}</span></td>
                    </tr>
                  ))}
                  {result && result.items.length===0 && (
                    <tr><td colSpan={7} className="muted">No messages match these filters.</td></tr>
                  )}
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

          {selected && (
            <section className="surface mi-detail" style={{padding:20}} aria-label="Message details">
              <div className="mi-actions" style={{justifyContent:"space-between",marginBottom:12}}>
                <h2 style={{margin:0,fontSize:17}}>Message details</h2>
                <button type="button" className="ghost" onClick={()=>
                {setSelected(null);setContent({status:"idle"});}}>Close</button>
              </div>
              <dl>
                <dt>Subject</dt><dd>{selected.subject ?? "(no subject)"}</dd>
                <dt>Direction</dt><dd>{selected.direction==="OUTBOUND"?"Outgoing (Sent folder)":"Incoming (Inbox)"}</dd>
                <dt>Company mailbox</dt><dd>{selected.mailbox_address}</dd>
                <dt>Sender</dt><dd>{selected.sender ?? "—"}</dd>
                <dt>To</dt><dd>{selected.recipients ?? "—"}</dd>
                <dt>Cc</dt><dd>{selected.cc ?? "—"}</dd>
                <dt>Sent</dt><dd>{when(selected.sent_at)}</dd>
                <dt>Last synced</dt><dd>{when(selected.synced_at)}</dd>
                <dt>Message-ID</dt><dd>{selected.message_id_header ?? "—"}</dd>
                <dt>Viewed by IT</dt><dd>{selected.viewers.length>0?"Yes":"No"}</dd>
                <dt>Viewers</dt>
                <dd>{selected.viewers.length===0?"—":selected.viewers.map(v=>`${v.username} (${v.view_count}×, last ${when(v.last_viewed_at)})`).join("; ")}</dd>
              </dl>
              <ContentPanel state={content}/>
            </section>
          )}
        </div>
      )}

      {tab==="mailboxes" && (
        <div className="mi-two">
          <section className="surface" aria-label="Mailbox sync health">
            <div className="table-toolbar"><h2 style={{margin:0,fontSize:16}}>Authorized mailboxes</h2></div>
            <div className="mi-table-wrap">
              <table className="mi-table">
                <thead><tr><th>Mailbox</th><th>Owner</th><th>Sent</th><th>Received</th><th>Not viewed (me)</th><th>Not viewed (any)</th><th>Last success</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {mailboxes.map(m=>(
                    <tr key={m.id}>
                      <td>{m.address}<div className="muted">{m.display_name}</div></td>
                      <td>
                        {access?.canManageTeam
                          ? <div className="mi-actions">
                              <input aria-label={`Owner username for ${m.address}`} placeholder="staff username" maxLength={80}
                                value={owners[m.id] ?? m.owner_username ?? ""}
                                onChange={e=>setOwners(prev=>({...prev,[m.id]:e.target.value}))}/>
                              <button type="button" className="ghost" disabled={busy} onClick={()=>saveOwner(m)}>Save</button>
                            </div>
                          : (m.owner_username ?? "—")}
                      </td>
                      <td>{m.sent_count}</td>
                      <td>{m.received_count}</td>
                      <td>{m.not_viewed_by_me_count}</td>
                      <td>{m.not_viewed_count}</td>
                      <td>{when(m.last_success_at)}</td>
                      <td>
                        <span className={`mi-pill ${m.last_sync_status==="FAILED"?"new":"seen"}`}>{m.last_sync_status}</span>
                        {m.last_sync_error && <div className="muted">{m.last_sync_error}</div>}
                      </td>
                      <td>
                        <div className="mi-actions">
                          <button type="button" className="ghost" disabled={busy} onClick={()=>testMailbox(m.id)}>Test connection</button>
                          <button type="button" className="ghost" disabled={busy} onClick={()=>syncMailbox(m.id)}>Sync now</button>
                        </div>
                        {connections[m.id] && (
                          <div className="muted" role="status" style={{marginTop:6}}>
                            {connections[m.id].ok
                              ? `Connected. ${connections[m.id].folders.length} folder(s): ${connections[m.id].folders.slice(0,8).join(", ")}${connections[m.id].folders.length>8?" …":""}`
                              : `Connection failed (${connections[m.id].code}). Check the authorization code and tenant IMAP settings.`}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {mailboxes.length===0 && <tr><td colSpan={9} className="muted">No mailboxes are in your monitoring scope.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface" aria-label="Register mailbox">
            <div className="table-toolbar"><h2 style={{margin:0,fontSize:16}}>Register an approved mailbox</h2></div>
            <p className="muted" style={{padding:"12px 18px 0"}}>
              Use only company-authorized mailboxes. The IMAP authorization code is encrypted at rest and is never shown again.
            </p>
            <form className="mi-form" onSubmit={registerMailbox}>
              <label>Company email<input type="email" required value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>
              <label>Display name<input required maxLength={120} value={form.displayName} onChange={e=>setForm({...form,displayName:e.target.value})}/></label>
              <label>IMAP authorization code<input type="password" required maxLength={128} autoComplete="off" value={form.authorizationCode} onChange={e=>setForm({...form,authorizationCode:e.target.value})}/></label>
              {access?.canManageTeam && (
                <label>Owner staff username (optional)<input maxLength={80} value={form.ownerUsername} onChange={e=>setForm({...form,ownerUsername:e.target.value})}/></label>
              )}
              <div className="mi-actions"><button type="submit" disabled={busy}>Register mailbox</button></div>
            </form>
          </section>
        </div>
      )}

      {tab==="team" && (
        <section className="surface" aria-label="IT team">
          <div className="table-toolbar"><h2 style={{margin:0,fontSize:16}}>IT team</h2></div>
          <p className="muted" style={{padding:"12px 18px 0"}}>
            IT team members monitor every registered mailbox, including mailboxes added later. Administrators are included automatically.
          </p>
          <div className="mi-table-wrap">
            <table className="mi-table">
              <thead><tr><th>Staff</th><th>Role</th><th>Added by</th><th>Since</th><th>Actions</th></tr></thead>
              <tbody>
                {team.map(member=>(
                  <tr key={member.staff_id}>
                    <td>{member.username}{!member.enabled && <span className="muted"> (disabled)</span>}</td>
                    <td>{member.role}</td>
                    <td>{member.granted_by}</td>
                    <td>{when(member.created_at)}</td>
                    <td>
                      {member.implicit
                        ? <span className="muted">Administrator</span>
                        : access?.canManageTeam
                          ? <button type="button" className="ghost" disabled={busy} onClick={()=>removeMember(member)}>Remove</button>
                          : "—"}
                    </td>
                  </tr>
                ))}
                {team.length===0 && <tr><td colSpan={5} className="muted">No IT team members yet.</td></tr>}
              </tbody>
            </table>
          </div>
          {access?.canManageTeam && (
            <form className="mi-form" onSubmit={addMember}>
              <label>Add staff by username<input required maxLength={80} value={newMember} onChange={e=>setNewMember(e.target.value)}/></label>
              <div className="mi-actions"><button type="submit" disabled={busy}>Add to IT team</button></div>
            </form>
          )}
        </section>
      )}

      {tab==="audit" && (
        <section className="surface" aria-label="IT activity audit">
          <div className="table-toolbar"><h2 style={{margin:0,fontSize:16}}>IT activity audit</h2></div>
          <div className="mi-table-wrap">
            <table className="mi-table">
              <thead><tr><th>When</th><th>IT member</th><th>Action</th><th>Mailbox</th><th>Subject</th></tr></thead>
              <tbody>
                {audit.map((row,index)=>(
                  <tr key={`${row.viewed_at}-${index}`}>
                    <td>{when(row.viewed_at)}</td>
                    <td>{row.actor}</td>
                    <td>Viewed ({row.direction==="OUTBOUND"?"outgoing":"incoming"})</td>
                    <td>{row.mailbox_address}</td>
                    <td>{row.subject ?? "(no subject)"}</td>
                  </tr>
                ))}
                {audit.length===0 && <tr><td colSpan={5} className="muted">No IT view events yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}

function ContentPanel({state}:
{state:ContentState})
{
  if(state.status==="idle") return null;
  if(state.status==="loading") return <p className="muted" style={{marginTop:14}} role="status">Loading preview…</p>;
  if(state.status==="error") return <p className="muted" style={{marginTop:14}} role="alert">Preview unavailable: {state.error}</p>;
  const data=state.data;
  if(!data) return null;
  return(
    <div style={{marginTop:14,display:"grid",gap:12}}>
      <h3 style={{margin:0,fontSize:14}}>Preview</h3>
      {data.htmlOnly && <p className="muted" style={{margin:0}}>This message has only an HTML body. HTML is not rendered in this release, so no preview is shown.</p>}
      {!data.htmlOnly && data.text===null && <p className="muted" style={{margin:0}}>No plain-text part in this message.</p>}
      {data.text!==null && (
        <>
          {                                                                                   }
          <pre className="mi-body" style={{whiteSpace:"pre-wrap",wordBreak:"break-word",margin:0,maxHeight:360,overflow:"auto",font:"inherit",fontSize:13,padding:12,border:"1px solid var(--line)",borderRadius:10,background:"var(--surface)"}}>{data.text}</pre>
          {data.truncated && <p className="muted" style={{margin:0}}>Preview truncated.</p>}
        </>
      )}
      <h3 style={{margin:0,fontSize:14}}>Attachments</h3>
      {data.attachments.length===0
        ? <p className="muted" style={{margin:0}}>None.</p>
        : <ul style={{margin:0,paddingLeft:18,fontSize:13}}>
            {data.attachments.map((a,i)=>(
              <li key={`${a.filename??"attachment"}-${i}`}>{a.filename ?? "(unnamed)"} · {a.contentType} · {sizeLabel(a.sizeBytes)}</li>
            ))}
          </ul>}
      <p className="muted" style={{margin:0}}>Attachments are listed only. Downloads are not available in this release.</p>
    </div>
  );
}

function Metric({label,value}:
{label:string;value:number|undefined})
{
  return(
    <section className="surface mi-metric" aria-label={label}>
      <span className="muted">{label}</span>
      <strong>{value??"—"}</strong>
    </section>
  );
}
