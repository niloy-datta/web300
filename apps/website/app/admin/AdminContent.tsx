'use client';

import { useEffect, useState } from 'react';

import type { CMSFull, ExtendedJob, BlogPost } from './page';
import styles from './admin.module.css';
import { siteConfig } from '@/config/site';

type Props =
{
  tab:string;
  draft: CMSFull;
  updateDraft:(change:(data:CMSFull)=>void)=>void;
  busy:boolean;
  setBusy:(value:boolean)=>void;
  setError:(message:string)=>void;
  setNotice:(message:string)=>void;
};
type MediaAsset =
{name:string;path:string;size?:number};
export const uid = () => crypto.randomUUID();
const newJob = ():ExtendedJob => ({id:'career-'+uid(),title:'New opportunity',department:'Operations',location:'To be confirmed',type:'Full-Time',experience:'',summary:'',requirements:[],visible:false});
const newPost = ():BlogPost => ({id:'post-'+uid(),slug:'',title:'',excerpt:'',body:'',cover:'',published:false,date:new Date().toISOString().slice(0,10)});
export async function request(path:string,init?:RequestInit):Promise<unknown>
{
  const response=await fetch('/admin/api/'+path,{
    ...init, cache:'no-store',
    headers:{'X-SHL-Admin':'1',...init?.headers}
  });
  const body=await response.json();
  if(!response.ok) throw new Error(body.error || 'The request could not be completed. Please try again.');
  return body;
}
export async function uploadMedia(file:File):Promise<string>
{
  const result = await request('upload',{method:'POST',headers:{'Content-Type':file.type},body:file}) as
  {path:string};
  return result.path;
}
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const preview=(s:string)=>s.startsWith('/')?basePath+s:s;
export function Field({label,value,onChange,multiline=false}:
{label:string;value:string;onChange:(value:string)=>void;multiline?:boolean})
{
  return <label className={styles.field}>{label}{multiline?<textarea rows={3} value={value} onChange={(e)=>onChange(e.target.value)}/>:<input value={value} onChange={(e)=>onChange(e.target.value)}/>}</label>;
}
export function Panel({title,description,children,action}:
{title:string;description?:string;children:React.ReactNode;action?:React.ReactNode})
{
  return <section className={styles.panel}><div className={styles.panelHead}><div><h2>{title}</h2>{description&&<p>{description}</p>}</div>{action}</div>{children}</section>;
}
export default function AdminContent({tab,draft,updateDraft,busy,setBusy,setError,setNotice}:Props)
{
  const [assets,setAssets]=useState<MediaAsset[]>([]);
  const [mediaLoaded,setMediaLoaded]=useState(false);
  const [filter,setFilter]=useState('');
  const [selected,setSelected]=useState<string|null>(null);

  useEffect(()=>
  {
    if(tab!=='media')return;
    let cancelled=false;
    (async()=>
    {
      try
      {
        const entries=await request('media') as MediaAsset[];
        if(!cancelled)
        {setAssets(entries.filter(item=>/\.(png|jpe?g|webp)$/i.test(item.name)));setMediaLoaded(true);}
      }catch(error)
      {if(!cancelled)
      {setError(error instanceof Error?error.message:'Could not load media library');setMediaLoaded(true);}}
    })();
    return()=>
    {cancelled=true;};
  },[tab,setError]);

  async function upload(file?:File)
  {
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type))
    {setError('Only JPEG, PNG and WebP are supported.');return;}
    if(file.size>3*1024*1024)
    {setError('Optimize images to less than 3MB before uploading.');return;}
    setBusy(true);setError('');
    try
    {
      const path=await uploadMedia(file);
      setAssets((items)=>[{name:path.split('/').pop()!,path,size:file.size},...items]);
      setNotice('Image uploaded. Copy its path into a photo field, then publish to show it on the website.');
    }catch(error)
    {setError(error instanceof Error?error.message:'Upload failed');}
    finally
    {setBusy(false);}
  }

  if(tab==='trading')return <div className={styles.content}>
    <Panel title="Trading section introduction" description="The public website focuses on steel, chemical and truck product lines.">
      <Field label="Eyebrow label" value={draft.trading.eyebrow} onChange={(v)=>updateDraft((d)=>
      {d.trading.eyebrow=v;})}/>
      <Field label="Main heading" value={draft.trading.headline} onChange={(v)=>updateDraft((d)=>
      {d.trading.headline=v;})}/>
      <Field label="Highlighted heading" value={draft.trading.highlight} onChange={(v)=>updateDraft((d)=>
      {d.trading.highlight=v;})}/>
      <Field label="Portfolio introduction" value={draft.trading.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.trading.description=v;})}/>
    </Panel>
    <Panel title="Core product categories" description="Edit the three featured product lines. The complete product list is drawn from the approved SHL catalogs.">
      {draft.trading.categories.map((category,index)=><article key={category.id} className={styles.itemEditor}>
        <div className={styles.itemBody}>
          <strong>{category.name}</strong>
          <div className={styles.fieldGrid}>
            <Field label="Category name" value={category.name} onChange={(v)=>updateDraft((d)=>
            {d.trading.categories[index].name=v;})}/>
            <Field label="Short tagline" value={category.tagline} onChange={(v)=>updateDraft((d)=>
            {d.trading.categories[index].tagline=v;})}/>
          </div>
          <Field label="Category description" value={category.description} multiline onChange={(v)=>updateDraft((d)=>
          {d.trading.categories[index].description=v;})}/>
          <Field label="Highlights (one per line)" value={category.highlights.join('\n')} multiline onChange={(v)=>updateDraft((d)=>
          {d.trading.categories[index].highlights=v.split('\n').map(x=>x.trim()).filter(Boolean);})}/>
        </div>
      </article>)}
    </Panel>
    <Panel title="Product catalog" description="Manage individual listed products. Changes are staged in the website draft and publish through the normal approval process.">
      {Object.entries(draft.trading.catalog).map(([key,portfolio])=><details key={key} style={{padding:'12px 0',borderBottom:'1px solid var(--border-color)'}}>
        <summary style={{fontWeight:700,cursor:'pointer',padding:'8px 0'}}>{key === 'steel' ? 'Steel Products' : key === 'chemicals' ? 'Chemical Products' : 'Truck Products'} — {portfolio.groups.reduce((sum,g)=>sum+g.products.length,0)} catalog entries</summary>
        {portfolio.groups.map((group,groupIndex)=><div key={groupIndex} className={styles.itemEditor} style={{marginTop:14}}>
          <div className={styles.itemBody}>
            <Field label="Product group" value={group.title} onChange={(v)=>updateDraft((d)=>
            {d.trading.catalog[key].groups[groupIndex].title=v;})}/>
            {group.products.map((product,productIndex)=><div key={productIndex} className={styles.inlineActions} style={{alignItems:'end'}}>
              <div style={{flex:'1 1 220px'}}><Field label="Product name" value={product.name} onChange={(v)=>updateDraft((d)=>
              {d.trading.catalog[key].groups[groupIndex].products[productIndex].name=v;})}/></div>
              {key==='chemicals' && <div style={{flex:'0 1 180px'}}><Field label="CAS number" value={product.cas??''} onChange={(v)=>updateDraft((d)=>
              {d.trading.catalog[key].groups[groupIndex].products[productIndex].cas=v;})}/></div>}
              <button className={styles.delete} type="button" onClick={()=>updateDraft((d)=>
              {d.trading.catalog[key].groups[groupIndex].products.splice(productIndex,1);})}>Remove</button>
            </div>)}
            <button className={styles.outline} type="button" onClick={()=>updateDraft((d)=>
            {d.trading.catalog[key].groups[groupIndex].products.push(key==='chemicals'?{name:'New chemical product',cas:''}:{name:'New product'});})}>+ Add product</button>
          </div>
        </div>)}
        <button className={styles.outline} type="button" onClick={()=>updateDraft((d)=>
        {d.trading.catalog[key].groups.push({title:'New product group',products:[]});})}>+ Add product group</button>
      </details>)}
    </Panel>
  </div>;

  if(tab==='company')return <div className={styles.content}>
    <Panel title="Company overview" description="Copy shown in the About section; market positioning is worldwide rather than country-limited.">
      <Field label="Heading" value={draft.about.headline} onChange={(v)=>updateDraft((d)=>
      {d.about.headline=v;})}/>
      <Field label="Main introduction" value={draft.about.paragraphOne} multiline onChange={(v)=>updateDraft((d)=>
      {d.about.paragraphOne=v;})}/>
      <Field label="Supporting paragraph" value={draft.about.paragraphTwo} multiline onChange={(v)=>updateDraft((d)=>
      {d.about.paragraphTwo=v;})}/>
      <Field label="Corporate network introduction" value={draft.about.networkIntro} multiline onChange={(v)=>updateDraft((d)=>
      {d.about.networkIntro=v;})}/>
    </Panel>
    <Panel title="Company capabilities" description="Edit each bullet independently.">
      {draft.about.features.map((feature,index)=><div key={index} className={styles.inlineActions}><div style={{flex:'1 1 260px'}}><Field label={'Capability '+(index+1)} value={feature} onChange={(v)=>updateDraft((d)=>
      {d.about.features[index]=v;})}/></div><button className={styles.delete} onClick={()=>updateDraft((d)=>
      {d.about.features.splice(index,1);})}>Remove</button></div>)}
      <button className={styles.outline} type="button" onClick={()=>updateDraft((d)=>
      {d.about.features.push('New capability');})}>+ Add capability</button>
    </Panel>
  </div>;

  if(tab==='network')return <div className={styles.content}>
    <Panel title="Global network & service coverage" description="Do not claim unverified country coverage or fixed transit times.">
      <Field label="Section heading" value={draft.coverage.headline} onChange={(v)=>updateDraft((d)=>
      {d.coverage.headline=v;})}/>
      <Field label="Network description" value={draft.coverage.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.coverage.description=v;})}/>
    </Panel>
    <Panel title="Network capabilities" description="Description cards under the route map." action={<button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
    {d.coverage.capabilities.push({id:'network-'+uid(),title:'New capability',description:''});})}>+ Add capability</button>}>
      {draft.coverage.capabilities.map((item,index)=><article className={styles.itemEditor} key={item.id}><div className={styles.itemNumber}>{index+1}</div><div className={styles.itemBody}><Field label="Title" value={item.title} onChange={(v)=>updateDraft((d)=>
      {d.coverage.capabilities[index].title=v;})}/><Field label="Description" value={item.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.coverage.capabilities[index].description=v;})}/><button type="button" className={styles.delete} onClick={()=>updateDraft((d)=>
      {d.coverage.capabilities.splice(index,1);})}>Remove capability</button></div></article>)}
    </Panel>
  </div>;

  if(tab==='pagecopy')return <div className={styles.content}>
    <Panel title="Navigation labels" description="Change the menu and primary quote button text.">
      <div className={styles.fieldGrid}>{(Object.keys(draft.navigation) as (keyof CMSFull['navigation'])[]).map((key)=><Field key={key} label={key.charAt(0).toUpperCase()+key.slice(1)} value={draft.navigation[key]} onChange={(v)=>updateDraft((d)=>
      {d.navigation[key]=v;})}/>)}</div>
    </Panel>
    <Panel title="Control tower" description="Edit the section heading, route modes and milestones.">
      <div className={styles.fieldGrid}><Field label="Eyebrow" value={draft.nexus.eyebrow} onChange={(v)=>updateDraft((d)=>
      {d.nexus.eyebrow=v;})}/><Field label="Heading" value={draft.nexus.headline} onChange={(v)=>updateDraft((d)=>
      {d.nexus.headline=v;})}/><Field label="Action label" value={draft.nexus.actionLabel} onChange={(v)=>updateDraft((d)=>
      {d.nexus.actionLabel=v;})}/></div>
      <Field label="Description" value={draft.nexus.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.nexus.description=v;})}/>
      {draft.nexus.modes.map((mode,index)=><article className={styles.itemEditor} key={mode.id}><div className={styles.itemBody}><div className={styles.fieldGrid}><Field label="Mode name" value={mode.label} onChange={(v)=>updateDraft((d)=>
      {d.nexus.modes[index].label=v;})}/><Field label="Short code" value={mode.code} onChange={(v)=>updateDraft((d)=>
      {d.nexus.modes[index].code=v;})}/><Field label="Route" value={mode.route} onChange={(v)=>updateDraft((d)=>
      {d.nexus.modes[index].route=v;})}/></div><Field label="Mode description" value={mode.focus} multiline onChange={(v)=>updateDraft((d)=>
      {d.nexus.modes[index].focus=v;})}/><Field label="Milestones (one per line)" value={mode.steps.join('\n')} multiline onChange={(v)=>updateDraft((d)=>
      {d.nexus.modes[index].steps=v.split('\n').map((x)=>x.trim()).filter(Boolean);})}/></div></article>)}
    </Panel>
    <Panel title="Shipment journey" description="Edit the full journey story and every stage.">
      <div className={styles.fieldGrid}>{(['eyebrow','headline','statementTop','statementBottom','actionLabel'] as const).map((key)=><Field key={key} label={key} value={draft.journey[key]} onChange={(v)=>updateDraft((d)=>
      {d.journey[key]=v;})}/>)}</div><Field label="Description" value={draft.journey.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.journey.description=v;})}/>
      {draft.journey.steps.map((step,index)=><article className={styles.itemEditor} key={index}><div className={styles.itemBody}><div className={styles.fieldGrid}><Field label={'Step '+(index+1)} value={step.title} onChange={(v)=>updateDraft((d)=>
      {d.journey.steps[index].title=v;})}/><Field label="Description" value={step.description} onChange={(v)=>updateDraft((d)=>
      {d.journey.steps[index].description=v;})}/></div><button type="button" className={styles.delete} onClick={()=>updateDraft((d)=>
      {d.journey.steps.splice(index,1);})}>Remove step</button></div></article>)}
      <button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
      {d.journey.steps.push({title:'NEW STEP',description:'Describe this stage'});})}>+ Add journey step</button>
    </Panel>
    <Panel title="Why choose SHL" description="Edit the responsibility section and its reason cards.">
      <div className={styles.fieldGrid}><Field label="Eyebrow" value={draft.responsibility.eyebrow} onChange={(v)=>updateDraft((d)=>
      {d.responsibility.eyebrow=v;})}/><Field label="Heading" value={draft.responsibility.headline} onChange={(v)=>updateDraft((d)=>
      {d.responsibility.headline=v;})}/></div><Field label="Description" value={draft.responsibility.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.responsibility.description=v;})}/>
      {draft.responsibility.reasons.map((reason,index)=><article className={styles.itemEditor} key={index}><div className={styles.itemBody}><Field label="Reason title" value={reason.title} onChange={(v)=>updateDraft((d)=>
      {d.responsibility.reasons[index].title=v;})}/><Field label="Description" value={reason.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.responsibility.reasons[index].description=v;})}/><button type="button" className={styles.delete} onClick={()=>updateDraft((d)=>
      {d.responsibility.reasons.splice(index,1);})}>Remove reason</button></div></article>)}
      <button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
      {d.responsibility.reasons.push({title:'New reason',description:''});})}>+ Add reason</button>
    </Panel>
    <Panel title="Quote and contact forms" description="Edit public headings, button labels and contact inquiry choices.">
      <div className={styles.fieldGrid}>{(['quoteHeading','quoteButton','contactHeading','contactFormHeading','contactButton'] as const).map((key)=><Field key={key} label={key} value={draft.forms[key]} onChange={(v)=>updateDraft((d)=>
      {d.forms[key]=v;})}/>)}</div><Field label="Quote description" value={draft.forms.quoteDescription} multiline onChange={(v)=>updateDraft((d)=>
      {d.forms.quoteDescription=v;})}/><Field label="Contact description" value={draft.forms.contactDescription} multiline onChange={(v)=>updateDraft((d)=>
      {d.forms.contactDescription=v;})}/>{draft.forms.inquiryTypes.map((item,index)=><Field key={item.value} label={`Inquiry label: ${item.value}`} value={item.label} onChange={(v)=>updateDraft((d)=>
      {d.forms.inquiryTypes[index].label=v;})}/>)}
    </Panel>
  </div>;

  if(tab==='value')return <div className={styles.content}>
    <Panel title="Value-added solutions" description="Update the section description and the individual specialist services.">
      <Field label="Eyebrow" value={draft.valueAddedIntro.eyebrow} onChange={(v)=>updateDraft((d)=>
      {d.valueAddedIntro.eyebrow=v;})}/>
      <Field label="Heading" value={draft.valueAddedIntro.headline} onChange={(v)=>updateDraft((d)=>
      {d.valueAddedIntro.headline=v;})}/>
      <Field label="Description" value={draft.valueAddedIntro.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.valueAddedIntro.description=v;})}/>
    </Panel>
    <Panel title="Specialist service cards" description="Add, edit, reorder or hide the cards shown in this section." action={<button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
    {d.valueAdded.push({id:'vas-'+uid(),icon:'✦',title:'New service',description:'',visible:false});})}>+ Add service</button>}>
      <div className={styles.editorList}>{draft.valueAdded.map((service,index)=><article key={service.id} className={styles.itemEditor}>
        <div className={styles.itemNumber}>{service.icon||index+1}</div>
        <div className={styles.itemBody}>
          <div className={styles.fieldGrid}>
            <Field label="Title" value={service.title} onChange={(v)=>updateDraft((d)=>
            {d.valueAdded[index].title=v;})}/>
            <Field label="Icon (one emoji or symbol)" value={service.icon} onChange={(v)=>updateDraft((d)=>
            {d.valueAdded[index].icon=v;})}/>
          </div>
          <Field label="Description" value={service.description} multiline onChange={(v)=>updateDraft((d)=>
          {d.valueAdded[index].description=v;})}/>
          <div className={styles.inlineActions}>
            <label className={styles.checkline}><input type="checkbox" checked={service.visible} onChange={(e)=>updateDraft((d)=>
            {d.valueAdded[index].visible=e.target.checked;})}/> Visible</label>
            <button type="button" disabled={index===0} aria-label="Move up" onClick={()=>updateDraft((d)=>
            {[d.valueAdded[index-1],d.valueAdded[index]]=[d.valueAdded[index],d.valueAdded[index-1]];})}>↑</button>
            <button type="button" disabled={index===draft.valueAdded.length-1} aria-label="Move down" onClick={()=>updateDraft((d)=>
            {[d.valueAdded[index+1],d.valueAdded[index]]=[d.valueAdded[index],d.valueAdded[index+1]];})}>↓</button>
            <button type="button" className={styles.delete} onClick={()=>
            {if(window.confirm(`Remove “${service.title||'this service'}”?`))updateDraft((d)=>
            {d.valueAdded.splice(index,1);});}}>Remove</button>
          </div>
        </div>
      </article>)}</div>
    </Panel>
  </div>;

  if(tab==='careers')return <div className={styles.content}>
    <Panel title="Recruitment section" description="Only publish genuine, currently open roles.">
      <Field label="Headline" value={draft.careersIntro.headline} onChange={(v)=>updateDraft((d)=>
      {d.careersIntro.headline=v;})}/>
      <Field label="Description" value={draft.careersIntro.description} multiline onChange={(v)=>updateDraft((d)=>
      {d.careersIntro.description=v;})}/>
    </Panel>
    <Panel title="Job openings" description="Create vacancies, edit requirements, or close a position by unticking Open." action={<button className={styles.outline} type="button" onClick={()=>updateDraft((d)=>
    {d.careers.unshift(newJob());})}>+ New job</button>}>
      <div className={styles.editorList}>{draft.careers.map((job,index)=><article key={job.id} className={styles.itemEditor}><div className={styles.itemBody}>
        <div className={styles.fieldGrid}>
          <Field label="Job title" value={job.title} onChange={(v)=>updateDraft((d)=>
          {d.careers[index].title=v;})}/>
          <Field label="Department" value={job.department} onChange={(v)=>updateDraft((d)=>
          {d.careers[index].department=v;})}/>
          <Field label="Location" value={job.location} onChange={(v)=>updateDraft((d)=>
          {d.careers[index].location=v;})}/>
          <Field label="Employment type" value={job.type} onChange={(v)=>updateDraft((d)=>
          {d.careers[index].type=v;})}/>
          <Field label="Experience" value={job.experience} onChange={(v)=>updateDraft((d)=>
          {d.careers[index].experience=v;})}/>
        </div>
        <Field label="Summary" value={job.summary} multiline onChange={(v)=>updateDraft((d)=>
        {d.careers[index].summary=v;})}/>
        <Field label="Requirements (one per line)" value={job.requirements.join('\n')} multiline onChange={(v)=>updateDraft((d)=>
        {d.careers[index].requirements=v.split('\n').map((x)=>x.trim()).filter(Boolean);})}/>
        <div className={styles.inlineActions}>
          <label className={styles.checkline}><input type="checkbox" checked={job.visible} onChange={(e)=>updateDraft((d)=>
          {d.careers[index].visible=e.target.checked;})}/> Open / visible vacancy</label>
          <button type="button" className={styles.delete} onClick={()=>
          {if(window.confirm(`Remove “${job.title||'this job'}”?`))updateDraft((d)=>
          {d.careers.splice(index,1);});}}>Remove</button>
        </div>
      </div></article>)}</div>
    </Panel>
  </div>;

  if(tab==='partners')return <div className={styles.content}>
    <Panel title="Partner and client brand carousel" description="Only publish organizations you have permission to display. Logo paths must start with /." action={<button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
    {d.partners.push({id:'partner-'+uid(),name:'New approved partner',logo:'/brands/',visible:false});})}>+ Add partner</button>}>
      <div className={styles.editorList}>{draft.partners.map((brand,index)=><article key={brand.id} className={styles.itemEditor}>
        <div className={styles.thumbnail} style={{flexBasis:140,minHeight:70,backgroundSize:'contain',backgroundRepeat:'no-repeat',backgroundColor:'#fff',backgroundImage:brand.logo.length>8?`url("${preview(brand.logo)}")`:undefined}}/>
        <div className={styles.itemBody}>
          <div className={styles.fieldGrid}>
            <Field label="Partner name" value={brand.name} onChange={(v)=>updateDraft((d)=>
            {d.partners[index].name=v;})}/>
            <Field label="Logo path from public folder" value={brand.logo} onChange={(v)=>updateDraft((d)=>
            {d.partners[index].logo=v;})}/>
          </div>
          <div className={styles.inlineActions}>
            <label className={styles.checkline}><input type="checkbox" checked={brand.visible} onChange={(e)=>updateDraft((d)=>
            {d.partners[index].visible=e.target.checked;})}/> Show brand</label>
            <button type="button" disabled={index===0} aria-label="Move up" onClick={()=>updateDraft((d)=>
            {[d.partners[index-1],d.partners[index]]=[d.partners[index],d.partners[index-1]];})}>↑</button>
            <button type="button" disabled={index===draft.partners.length-1} aria-label="Move down" onClick={()=>updateDraft((d)=>
            {[d.partners[index+1],d.partners[index]]=[d.partners[index],d.partners[index+1]];})}>↓</button>
            <button type="button" className={styles.delete} onClick={()=>
            {if(window.confirm(`Remove ${brand.name||'this partner'}?`))updateDraft((d)=>
            {d.partners.splice(index,1);});}}>Remove</button>
          </div>
        </div>
      </article>)}</div>
    </Panel>
  </div>;

  if(tab==='insights')
  {
    const posts=draft.articles;
    return <div className={styles.content}><Panel title="News, insights & announcements" description="Write practical industry updates and publish them to the public Insights page." action={<button type="button" className={styles.outline} onClick={()=>updateDraft((d)=>
    {d.articles.unshift(newPost());})}>+ New article</button>}>
      {posts.length===0&&<p>No articles yet. Create one, publish it and the public Insights page will display it.</p>}
      <div className={styles.editorList}>{posts.map((post,index)=><article key={post.id} className={styles.itemEditor}><div className={styles.itemBody}>
        <div className={styles.fieldGrid}>
        <Field label="Article title" value={post.title} onChange={(v)=>updateDraft((d)=>
        {d.articles[index].title=v;})}/>
        <Field label="Slug (URL-friendly identifier)" value={post.slug} onChange={(v)=>updateDraft((d)=>
        {d.articles[index].slug=v.toLowerCase().replace(/[^a-z0-9-]/g,'-').slice(0,90);})}/>
        <Field label="Publication date (YYYY-MM-DD)" value={post.date} onChange={(v)=>updateDraft((d)=>
        {d.articles[index].date=v;})}/>
        <Field label="Cover photo path" value={post.cover} onChange={(v)=>updateDraft((d)=>
        {d.articles[index].cover=v;})}/>
        </div>
        <Field label="Excerpt" value={post.excerpt} multiline onChange={(v)=>updateDraft((d)=>
        {d.articles[index].excerpt=v;})}/>
        <Field label="Article body (plain text, separate paragraphs with blank lines)" value={post.body} multiline onChange={(v)=>updateDraft((d)=>
        {d.articles[index].body=v;})}/>
        <div className={styles.inlineActions}><label className={styles.checkline}><input type="checkbox" checked={post.published} onChange={(e)=>updateDraft((d)=>
        {d.articles[index].published=e.target.checked;})}/> Published</label>
          <button type="button" className={styles.delete} onClick={()=>updateDraft((d)=>
          {d.articles.splice(index,1);})}>Delete article</button>
        </div>
      </div></article>)}</div>
      <a className={styles.outline} style={{marginTop:15}} href={new URL('insights/', siteConfig.website).toString()} target="_blank" rel="noopener noreferrer">Visit Insights page ↗</a>
    </Panel></div>;
  }

  if(tab==='media')return <div className={styles.content}>
    <Panel title="Media asset library" description="Upload photos for the hero slideshow, team, partners and news.">
      <label className={styles.upload} style={{width:"fit-content"}}>Upload image (max 3 MB)
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e)=>
        {void upload(e.target.files?.[0]);e.target.value="";}}/>
      </label>
      <p className={styles.small}>Upload only approved images. Uploaded images become public once you publish a change that uses them. Use “Copy image path” to paste an image into a photo field.</p>
      <label className={styles.field}>Search media by name<input placeholder="Filter photos..." value={filter} onChange={(e)=>setFilter(e.target.value)}/></label>
      {!mediaLoaded?<p>Loading published assets…</p>:assets.length===0?<p>No uploaded assets in the editor folders yet.</p>:
        <div className={styles.mediaGrid}>{assets.filter((asset)=>asset.name.toLowerCase().includes(filter.toLowerCase())).map((asset)=>
        {
          const p=asset.path;
          return <div key={asset.path} className={styles.mediaCard}>
            <div className={styles.mediaPreview} style={{backgroundImage:`url("${preview(p)}")`}}/>
            <strong title={asset.name}>{asset.name}</strong><small>{asset.size ? (asset.size/1024).toFixed(0)+' KB' : ''}</small>
            <button type="button" className={styles.outline} onClick={()=>
            {void navigator.clipboard.writeText(p);setSelected(asset.path);}}>Copy image path</button>
            {selected===asset.path&&<span className={styles.small}>Copied ✓</span>}
          </div>;
        })}</div>}
    </Panel>
  </div>;

  return null;
}
