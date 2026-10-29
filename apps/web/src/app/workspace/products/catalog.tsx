"use client";
import Link from "next/link";
import Image from "next/image";
import {useRouter,useSearchParams} from "next/navigation";
import {useCallback,useEffect,useMemo,useState,type FormEvent} from "react";
import {useWorkspaceIdentity} from "@/components/workspace-identity";
import "./products.css";

type Category=
{id:string;parentId:string|null;name:string;slug:string};
type Spec=
{fieldKey:string;label:string;value:string;unit:string|null};
type Product=
{id:string;categoryId:string;category:string;manufacturerId:string|null;manufacturer:string|null;modelCode:string|null;modelName:string;brand:string|null;description:string|null;status:"DRAFT"|"ACTIVE"|"ARCHIVED";createdBy:string;approvedBy:string|null;approvedAt:string|null;createdAt:string;updatedAt:string};
type Detail=
{product:Product;specifications:Spec[];applications:string[];configurations:string[];marketNotes:
{country:string;note:string}[];documents:
{id:string;label:string;reference:string;mediaType:string|null}[];suppliers:
{id:string;name:string;country:string|null}[]};
type Page=
{content:Product[];totalElements:number;totalPages:number};
type Template=
{fieldKey:string;label:string;unit:string|null};
type Supplier=
{id:string;name:string;country:string|null};
type Manufacturer=
{id:string;name:string;country:string|null;website:string|null};
async function api<T>(path:string,options?:RequestInit):Promise<T>
{const r=await fetch(path,{cache:"no-store",...options});if(r.status===401)throw Error("Your session expired.");if(!r.ok)
{let body="";try
{body=(await r.json()).detail||"";}catch
{}throw Error(body||`Request failed (${r.status})`);}return r.status===204?undefined as T:r.json() as Promise<T>;}
const rolesCanEdit=["ADMIN","MANAGEMENT","SOURCING"];
export function ProductCatalog()
{
 const {staff}=useWorkspaceIdentity();const [items,setItems]=useState<Page>({content:[],totalElements:0,totalPages:0});const [categories,setCategories]=useState<Category[]>([]);const [q,setQ]=useState("");const [category,setCategory]=useState("");const [status,setStatus]=useState("");const [sort,setSort]=useState("modelName");const [page,setPage]=useState(0);const [loading,setLoading]=useState(true);const [error,setError]=useState("");const [selected,setSelected]=useState<string[]>([]);
 const load=useCallback(()=>
 {let live=true;setLoading(true);Promise.all([api<Page>(`/api/products?q=${encodeURIComponent(q)}&categoryId=${category}&status=${status}&sort=${sort}&page=${page}&size=15`),api<Category[]>("/api/products/categories")]).then(([p,c])=>
 {if(live)
 {setItems(p);setCategories(c);setError("");}}).catch(e=>live&&setError(e.message)).finally(()=>live&&setLoading(false));return()=>
 {live=false;};},[q,category,status,sort,page]);
 useEffect(()=>
 {let cleanup=()=>
 {};let cancelled=false;const frame=requestAnimationFrame(()=>
 {if(!cancelled)cleanup=load();});return()=>
 {cancelled=true;cancelAnimationFrame(frame);cleanup();};},[load]);
 function compare(id:string)
 {const next=selected.includes(id)?selected.filter(x=>x!==id):selected.length<4?[...selected,id]:selected;if(next.length>4)return;setSelected(next);}
 return <main className="nx-products"><div className="prd-heading"><div><p className="prd-kicker">PRODUCT INTELLIGENCE</p><h1>Truck product catalog</h1><p>Compare verified catalog entries and reuse approved products in RFQs.</p></div>{rolesCanEdit.includes(staff?.role||"")&&<Link className="prd-primary" href="/workspace/products/new">＋ Add product</Link>}</div>
  <section className="prd-toolbar" aria-label="Catalog filters"><label>Search products<input value={q} onChange={e=>
  {setPage(0);setQ(e.target.value);}} placeholder="Model, brand, manufacturer or code" /></label><label>Category<select value={category} onChange={e=>
  {setPage(0);setCategory(e.target.value);}}><option value="">All categories</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label><label>Status<select value={status} onChange={e=>
  {setPage(0);setStatus(e.target.value);}}><option value="">All statuses</option><option>DRAFT</option><option>ACTIVE</option><option>ARCHIVED</option></select></label><label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option value="modelName">Model name</option><option value="category">Category</option><option value="manufacturer">Manufacturer</option><option value="updatedAt">Recently updated</option></select></label></section>
  {error&&<p className="prd-error" role="alert">{error} <button onClick={()=>void load()}>Retry</button></p>}
  <section className="prd-card"><div className="prd-card-head"><div><h2>Products</h2><p>{items.totalElements} catalog records · specifications are staff-entered references</p></div><Link href="/workspace/products/compare">Compare selected →</Link></div>
   {loading?<div className="prd-state" role="status">Loading truck products…</div>:items.content.length===0?<div className="prd-state"><strong>No products found</strong><p>Try a broader filter or add a product draft with sourced information.</p></div>:<div className="prd-table-wrap"><table><thead><tr><th>Compare</th><th>Product</th><th>Category</th><th>Manufacturer / brand</th><th>Status</th><th>Updated</th></tr></thead><tbody>{items.content.map(p=><tr key={p.id}><td><input aria-label={`Select ${p.modelName} for comparison`} type="checkbox" checked={selected.includes(p.id)} onChange={()=>compare(p.id)} disabled={!selected.includes(p.id)&&selected.length>=4}/></td><td><Link className="prd-product-link" href={`/workspace/products/${p.id}`}><strong>{p.modelName}</strong><small>{p.modelCode||"Model code not provided"}</small></Link></td><td>{p.category}</td><td>{p.manufacturer||"Not specified"}{p.brand&&<small className="prd-secondary">{p.brand}</small>}</td><td><span className={`prd-status ${p.status.toLowerCase()}`}>{p.status}</span></td><td>{new Date(p.updatedAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>}
   <footer className="prd-pagination"><span>Page {items.totalPages? page+1:0} of {items.totalPages}</span><div><button disabled={page===0||loading} onClick={()=>setPage(page-1)}>Previous</button><button disabled={page+1>=items.totalPages||loading} onClick={()=>setPage(page+1)}>Next</button></div></footer>
  </section>
  {selected.length>0&&<aside className="prd-comparebar"><span>{selected.length} selected · choose 2–4 products</span><Link aria-disabled={selected.length<2} className={selected.length<2?"disabled":""} href={selected.length>=2?`/workspace/products/compare?ids=${selected.join(",")}`:"/workspace/products"}>Open comparison</Link><button onClick={()=>setSelected([])}>Clear</button></aside>}
 </main>;
}

export function ProductDetailPage({id}:
{id:string})
{
 const {staff}=useWorkspaceIdentity();const [detail,setDetail]=useState<Detail|null>(null);const [quotes,setQuotes]=useState<Record<string,unknown>[]>([]);const [history,setHistory]=useState<Record<string,unknown>[]>([]);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [tick,setTick]=useState(0);
 useEffect(()=>
 {let live=true;Promise.all([api<Detail>(`/api/products/${id}`),api<Record<string,unknown>[]>(`/api/products/${id}/quotes`),api<Record<string,unknown>[]>(`/api/products/${id}/history`)]).then(([d,q,h])=>
 {if(live)
 {setDetail(d);setQuotes(q);setHistory(h);}}).catch(e=>live&&setError(e.message));return()=>
 {live=false;};},[id,tick]);
 async function action(path:string)
 {setBusy(true);setError("");try
 {await api(`/api/products/${id}/${path}`,{method:"POST"});setTick(t=>t+1);}catch(e)
 {setError((e as Error).message);}finally
 {setBusy(false);}}
 if(error&&!detail)return <main className="nx-products"><Link href="/workspace/products">← Product catalog</Link><p className="prd-error" role="alert">{error}</p></main>;
 if(!detail)return <main className="nx-products"><p role="status">Loading product details…</p></main>;
 const p=detail.product,manager=["ADMIN","MANAGEMENT"].includes(staff?.role||"");
 return <main className="nx-products"><Link className="prd-back" href="/workspace/products">← Product catalog</Link>{error&&<p className="prd-error" role="alert">{error}</p>}
  <section className="prd-detail-hero"><div><p className="prd-kicker">{p.category}</p><h1>{p.modelName}</h1><p>{p.manufacturer||"Manufacturer not recorded"}{p.brand?` · ${p.brand}`:""}{p.modelCode?` · ${p.modelCode}`:""}</p><span className={`prd-status ${p.status.toLowerCase()}`}>{p.status}</span></div><div className="prd-actions">{p.status==="DRAFT"&&["ADMIN","MANAGEMENT","SOURCING"].includes(staff?.role||"")&&<Link className="prd-button" href={`/workspace/products/${id}/edit`}>Edit draft</Link>}{manager&&p.status==="DRAFT"&&<button className="prd-primary" disabled={busy} onClick={()=>void action("approve")}>Approve product</button>}{manager&&p.status==="ACTIVE"&&<button className="prd-button" disabled={busy} onClick={()=>void action("archive")}>Archive</button>}</div></section>
  <section className="prd-detail-grid"><article className="prd-card"><h2>Technical specifications</h2>{detail.specifications.length?<dl className="prd-specs">{detail.specifications.map(s=><div key={s.fieldKey}><dt>{s.label}</dt><dd>{s.value}{s.unit?` ${s.unit}`:""}</dd></div>)}</dl>:<p className="prd-muted">No technical specifications recorded.</p>}<small>Values are user-entered and have not been independently verified.</small></article>
   <article className="prd-card"><h2>Product context</h2><p>{p.description||"No description recorded."}</p><h3>Applications</h3><TagList items={detail.applications}/><h3>Configurations</h3><TagList items={detail.configurations}/><h3>Market notes</h3>{detail.marketNotes.length?<ul>{detail.marketNotes.map((m,i)=><li key={i}><b>{m.country}</b> — {m.note}</li>)}</ul>:<p className="prd-muted">No country suitability notes recorded.</p>}</article>
   <article className="prd-card"><h2>Suppliers</h2>{detail.suppliers.length?<ul>{detail.suppliers.map(s=><li key={s.id}><Link href={`/workspace?view=suppliers&q=${encodeURIComponent(s.name)}`}>{s.name}</Link>{s.country&&` · ${s.country}`}</li>)}</ul>:<p className="prd-muted">No supplier relationship recorded.</p>}<h2>Product references</h2>{detail.documents.length?<ul>{detail.documents.map(d=><li key={d.id} className="prd-document">{d.mediaType?.startsWith("image/")&&<Image src={d.reference} alt={d.label} loading="lazy" unoptimized width={720} height={400}/>}<a href={d.reference} target="_blank" rel="noreferrer">{d.label} ↗</a></li>)}</ul>:<p className="prd-muted">No product references recorded.</p>}</article>
  </section>
  <section className="prd-card"><h2>Supplier quotation history</h2>{quotes.length?<div className="prd-table-wrap"><table><thead><tr><th>RFQ</th><th>Supplier</th><th>Revision</th><th>Unit price</th><th>MOQ</th><th>Lead time</th><th>Recorded</th></tr></thead><tbody>{quotes.map((q,i)=><tr key={i}><td>{String(q.rfq_reference||"")}</td><td>{String(q.supplier||"")}</td><td>{String(q.revision_number||"")}</td><td>{String(q.unit_price||"")} {String(q.currency||"")}</td><td>{String(q.moq||"")}</td><td>{String(q.lead_days||"")} days</td><td>{String(q.created_at||"")}</td></tr>)}</tbody></table></div>:<p className="prd-muted">No linked supplier quotations yet.</p>}</section>
  <section className="prd-card"><h2>Change history</h2>{history.length?<ol className="prd-history">{history.map((h,i)=><li key={i}><b>{String(h.action)}</b><span>{String(h.actor)} · {String(h.createdAt)}</span></li>)}</ol>:<p className="prd-muted">No history available.</p>}<p className="prd-muted">Created by {p.createdBy}{p.approvedBy?` · approved by ${p.approvedBy}`:""}</p></section>
 </main>;
}
function TagList({items}:
{items:string[]})
{return items.length?<ul>{items.map(x=><li key={x}>{x}</li>)}</ul>:<p className="prd-muted">Not recorded.</p>}

export function ProductForm({id}:
{id?:string})
{
 const router=useRouter();const {staff}=useWorkspaceIdentity();const [categories,setCategories]=useState<Category[]>([]);const [templates,setTemplates]=useState<Template[]>([]);const [suppliers,setSuppliers]=useState<Supplier[]>([]);const [manufacturers,setManufacturers]=useState<Manufacturer[]>([]);const [newManufacturer,setNewManufacturer]=useState("");const [manufacturerCountry,setManufacturerCountry]=useState("");const [selectedManufacturer,setSelectedManufacturer]=useState("");const [categoryName,setCategoryName]=useState("");const [categoryParent,setCategoryParent]=useState("");const [initial,setInitial]=useState<Detail|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [category,setCategory]=useState("");
 useEffect(()=>
 {let live=true;Promise.all([api<Category[]>("/api/products/categories"),api<
 {content:Supplier[]}>("/api/data/suppliers?size=100"),api<Manufacturer[]>("/api/products/manufacturers")]).then(([c,s,m])=>
 {if(live)
 {setCategories(c);setSuppliers(s.content);setManufacturers(m);const first=c.find(x=>!x.parentId);if(first)setCategory(first.id);}}).catch(e=>live&&setError(e.message));return()=>
 {live=false;};},[]);
 useEffect(()=>
 {if(!category)return;let live=true;api<Template[]>(`/api/products/templates?categoryId=${category}`).then(t=>live&&setTemplates(t)).catch(e=>live&&setError(e.message));return()=>
 {live=false;};},[category]);
 useEffect(()=>
 {if(!id)return;let live=true;api<Detail>(`/api/products/${id}`).then(d=>
 {if(live)
 {setInitial(d);setCategory(d.product.categoryId);setSelectedManufacturer(d.product.manufacturerId||"");}}).catch(e=>live&&setError(e.message));return()=>
 {live=false;};},[id]);
 async function addManufacturer()
 {if(!newManufacturer.trim())return;setBusy(true);setError("");try
 {const m=await api<Manufacturer>("/api/products/manufacturers",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:newManufacturer.trim(),country:manufacturerCountry.trim()||null})});setManufacturers(current=>[...current,m].sort((a,b)=>a.name.localeCompare(b.name)));setSelectedManufacturer(m.id);setNewManufacturer("");setManufacturerCountry("");}catch(e)
 {setError((e as Error).message);}finally
 {setBusy(false);}}
 async function addCategory()
 {if(!categoryName.trim())return;setBusy(true);setError("");try
 {const c=await api<Category>("/api/products/categories",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:categoryName.trim(),parentId:categoryParent||null})});setCategories(current=>[...current,c]);setCategory(c.id);setCategoryName("");setCategoryParent("");}catch(e)
 {setError((e as Error).message);}finally
 {setBusy(false);}}
 if(id&&!initial&&!error)return <main className="nx-products">Loading product…</main>;
 function parseLines(value:string,kind:"strings"|"notes"|"docs")
 {return value.split("\n").map(s=>s.trim()).filter(Boolean).map(line=>kind==="strings"?line:kind==="notes"?{country:line.split("|")[0]?.trim(),note:line.slice(line.indexOf("|")+1).trim()}:{label:line.split("|")[0]?.trim(),reference:line.split("|")[1]?.trim(),mediaType:line.split("|")[2]?.trim()||null});}
 async function submit(e:FormEvent<HTMLFormElement>)
 {e.preventDefault();setBusy(true);setError("");const form=new FormData(e.currentTarget);const specs=templates.map(t=>({fieldKey:t.fieldKey,label:t.label,value:String(form.get(`spec:${t.fieldKey}`)||"").trim(),unit:t.unit})).filter(s=>s.value);const extras=String(form.get("extraSpecs")||"").split("\n").map(x=>x.trim()).filter(Boolean).map(line=>
 {const [label,value,unit]=line.split("|").map(x=>x.trim());return {fieldKey:label.toLowerCase().replace(/[^a-z0-9]+/g,"-"),label,value,unit:unit||null};}).filter(s=>s.label&&s.value);
  const payload={categoryId:String(form.get("categoryId")),manufacturerId:selectedManufacturer||null,modelCode:String(form.get("modelCode")||"").trim()||null,modelName:String(form.get("modelName")||"").trim(),brand:String(form.get("brand")||"").trim()||null,description:String(form.get("description")||"").trim()||null,specifications:[...specs,...extras],applications:parseLines(String(form.get("applications")||""),"strings"),configurations:parseLines(String(form.get("configurations")||""),"strings"),marketNotes:parseLines(String(form.get("markets")||""),"notes"),documents:parseLines(String(form.get("documents")||""),"docs"),supplierIds:form.getAll("supplierIds").map(String)};
  try
  {const saved=await api<Product>(id?`/api/products/${id}`:"/api/products",{method:id?"PUT":"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});router.push(`/workspace/products/${saved.id}`);router.refresh();}catch(e)
  {setError((e as Error).message);}finally
  {setBusy(false);}}
 const p=initial?.product;const specs=new Map(initial?.specifications.map(s=>[s.fieldKey,s.value]));
 return <main className="nx-products"><Link className="prd-back" href={id?`/workspace/products/${id}`:"/workspace/products"}>← Back to catalog</Link><div className="prd-heading"><div><p className="prd-kicker">{id?"EDIT DRAFT":"NEW CATALOG RECORD"}</p><h1>{id?"Edit product draft":"Add a truck product"}</h1><p>Enter sourced details only. Leave unknown manufacturer specifications blank.</p></div></div>{error&&<p className="prd-error" role="alert">{error}</p>}
  <form className="prd-form prd-card" onSubmit={submit}><div className="prd-form-grid"><label>Category *<select name="categoryId" required value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c.id} value={c.id}>{c.parentId?"↳ ":""}{c.name}</option>)}</select></label><label>Manufacturer<select name="manufacturerId" value={selectedManufacturer} onChange={e=>setSelectedManufacturer(e.target.value)}><option value="">Not specified</option>{manufacturers.map(m=><option key={m.id} value={m.id}>{m.name}{m.country?` · ${m.country}`:""}</option>)}</select></label>
   <label>Model name *<input name="modelName" required maxLength={160} defaultValue={p?.modelName||""} placeholder="Manufacturer supplied name"/></label><label>Model code<input name="modelCode" maxLength={100} defaultValue={p?.modelCode||""} placeholder="If supplied"/></label><label>Brand reference<input name="brand" maxLength={120} defaultValue={p?.brand||""}/></label></div>
   {!id&&<fieldset><legend>Add manufacturer reference</legend><div className="prd-form-grid"><label>Manufacturer name<input value={newManufacturer} onChange={e=>setNewManufacturer(e.target.value)} maxLength={160}/></label><label>Country reference<input value={manufacturerCountry} onChange={e=>setManufacturerCountry(e.target.value)} maxLength={100}/></label></div><button type="button" onClick={()=>void addManufacturer()} disabled={busy||!newManufacturer.trim()}>Save manufacturer reference</button></fieldset>}
   {!id&&["ADMIN","MANAGEMENT"].includes(staff?.role||"")&&<fieldset><legend>Configure a category</legend><div className="prd-form-grid"><label>Category name<input value={categoryName} onChange={e=>setCategoryName(e.target.value)} maxLength={120}/></label><label>Parent category (optional)<select value={categoryParent} onChange={e=>setCategoryParent(e.target.value)}><option value="">Top-level category</option>{categories.filter(c=>!c.parentId).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div><button type="button" onClick={()=>void addCategory()} disabled={busy||!categoryName.trim()}>Add category</button></fieldset>}
   <label>Description<textarea name="description" maxLength={3000} rows={3} defaultValue={p?.description||""} placeholder="Source-backed overview only"/></label>
   <div className="prd-section-title"><h2>Technical specifications</h2><p>Template fields are prompts; blank means unknown.</p></div><div className="prd-form-grid">{templates.map(t=><label key={t.fieldKey}>{t.label}{t.unit?` (${t.unit})`:""}<input name={`spec:${t.fieldKey}`} defaultValue={specs.get(t.fieldKey)||""} /></label>)}</div><label>Other specifications<textarea name="extraSpecs" rows={3} placeholder="One per line: Field label | value | unit"/></label>
   <div className="prd-form-grid"><label>Applications<textarea name="applications" rows={3} defaultValue={initial?.applications.join("\n")||""} placeholder="One application per line"/></label><label>Vehicle configurations<textarea name="configurations" rows={3} defaultValue={initial?.configurations.join("\n")||""} placeholder="One configuration per line"/></label></div><label>Country / market suitability notes<textarea name="markets" rows={3} defaultValue={initial?.marketNotes.map(x=>`${x.country} | ${x.note}`).join("\n")||""} placeholder="One per line: country | sourced note"/></label><label>Product image or document references<textarea name="documents" rows={3} defaultValue={initial?.documents.map(x=>`${x.label} | ${x.reference} | ${x.mediaType||""}`).join("\n")||""} placeholder="One per line: label | HTTPS URL or internal path | media type"/></label>
   <fieldset><legend>Related suppliers</legend><div className="prd-supplier-pick">{suppliers.map(s=><label key={s.id}><input type="checkbox" name="supplierIds" value={s.id} defaultChecked={initial?.suppliers.some(x=>x.id===s.id)}/>{s.name}{s.country?` · ${s.country}`:""}</label>)}</div></fieldset>
   <p className="prd-note">New records are saved as drafts. A different management or admin account must approve them before they become selectable in RFQs.</p><footer><button type="button" className="prd-button" onClick={()=>router.back()} disabled={busy}>Cancel</button><button className="prd-primary" disabled={busy}>{busy?"Saving…":"Save product draft"}</button></footer>
  </form>
 </main>;
}

export function ProductCompare()
{
 const search=useSearchParams();
 const idQuery=search.get("ids")||"";const ids=useMemo(()=>idQuery.split(",").filter(Boolean).slice(0,4),[idQuery]);
 const [products,setProducts]=useState<Detail[]>([]);const [error,setError]=useState("");
 useEffect(()=>
 {if(ids.length<2)return;let live=true;
  api<Detail[]>(`/api/products/compare?ids=${ids.join(",")}`).then(x=>live&&setProducts(x)).catch(e=>live&&setError(e.message));
  return()=>
  {live=false;};
 },[ids,idQuery]);
 const keys=[...new Set(products.flatMap(p=>p.specifications.map(s=>s.fieldKey)))];
 const rows:
 {label:string;value:(product:Detail)=>string}[]=[
  {label:"Category",value:p=>p.product.category},
  {label:"Brand",value:p=>p.product.brand||"Not recorded"},
  {label:"Model code",value:p=>p.product.modelCode||"Not recorded"},
  {label:"Applications",value:p=>p.applications.join(", ")||"Not recorded"},
  {label:"Configurations",value:p=>p.configurations.join(", ")||"Not recorded"},
  {label:"Market notes",value:p=>p.marketNotes.map(m=>`${m.country}: ${m.note}`).join(" · ")||"Not recorded"},
  ...keys.map(key=>({label:products.flatMap(p=>p.specifications).find(s=>s.fieldKey===key)?.label||key,value:(p:Detail)=>
  {const spec=p.specifications.find(s=>s.fieldKey===key);return spec?`${spec.value}${spec.unit?` ${spec.unit}`:""}`:"Not recorded";}}))
 ];
 return <main className="nx-products"><Link className="prd-back" href="/workspace/products">← Product catalog</Link>
  <div className="prd-heading"><div><p className="prd-kicker">SIDE-BY-SIDE REVIEW</p><h1>Compare truck products</h1><p>Only active catalog products appear here.</p></div></div>
  {ids.length<2&&<p className="prd-state" role="status">Select two to four products from the catalog first.</p>}{error&&<p className="prd-error" role="status">{error}</p>}
  {products.length>0&&<section className="prd-card prd-table-wrap"><table className="prd-compare"><thead><tr><th>Attribute</th>
   {products.map(x=><th key={x.product.id}><Link href={`/workspace/products/${x.product.id}`}>{x.product.modelName}</Link><small>{x.product.manufacturer||"Manufacturer not recorded"}</small></th>)}
   </tr></thead><tbody>{rows.map(row=><tr key={row.label}><th>{row.label}</th>{products.map(p=><td key={p.product.id}>{row.value(p)}</td>)}</tr>)}</tbody></table></section>}
 </main>;
}
