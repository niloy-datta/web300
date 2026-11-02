'use client';

import { useEffect, useMemo, useState } from 'react';
import seed from '@/content/site-content.json';
import styles from './admin.module.css';
import AdminContent, { preview } from './AdminContent';
import AdminPeople from './AdminPeople';
import AdminHistory from './AdminHistory';
import AdminOverview from './AdminOverview';
import { NAV_GROUPS, TABS, type Tab } from './nav';
import { siteConfig } from '@/config/site';
import { isCurrentFormat, summarizeChanges } from './changes';

type Slide =
{ id: string; title: string; image: string; alt: string; enabled: boolean };
type Service =
{ id: string; title: string; description: string; enabled: boolean };
export type TeamMember =
{ id: string; name: string; role: string; email: string; whatsapp: string; image: string; linkedin: string; facebook: string; isExecutive: boolean; visible: boolean };
export type Testimonial =
{ id: string; client: string; role: string; project: string; image: string; quote: string; visible: boolean };
type CMS =
{
  version: number;
  settings:
  { tagline: string; metaDescription: string; announcement: string; contactEmail: string; contactPhone: string };
  hero:
  { eyebrow: string; title: string; highlight: string; description: string; primaryLabel: string; secondaryLabel: string; interval: number; autoplay: boolean; slides: Slide[] };
  services: Service[];
  sections: Record<string, boolean>;
  team: TeamMember[];
  testimonials: Testimonial[];
};

export type ExtendedJob =
{ id:string; title:string; department:string; location:string; type:string; experience:string; summary:string; requirements:string[]; visible:boolean };
export type Partner =
{ id:string; name:string; logo:string; visible:boolean };
export type ValueAddedItem =
{ id:string; icon:string; title:string; description:string; visible:boolean };
export type BlogPost =
{ id:string; slug:string; title:string; excerpt:string; body:string; cover:string; published:boolean; date:string };
export type CMSFull = CMS &
{
  trading:
  {eyebrow:string;headline:string;highlight:string;description:string;categories:
  {id:string;name:string;tagline:string;description:string;highlights:string[]}[];catalog:Record<string,
  {source:string;groups:
  {title:string;products:
  {name:string;cas?:string}[]}[]}>};
  about:
  {headline:string;paragraphOne:string;paragraphTwo:string;features:string[];networkIntro:string};
  coverage:
  {headline:string;description:string;capabilities:
  {id:string;title:string;description:string}[]};
  valueAddedIntro:
  {eyebrow:string;headline:string;description:string};
  valueAdded:ValueAddedItem[];
  careersIntro:
  {headline:string;description:string};
  careers:ExtendedJob[];
  partners:Partner[];
  articles:BlogPost[];
  settings:CMS['settings'] &
  {whatsapp:string;contactAddress:string;officeHours:string;timezone:string;facebook:string;linkedin:string;instagram:string;footerDescription:string};
  nexus:
  {eyebrow:string;headline:string;description:string;actionLabel:string;modes:
  {id:string;label:string;code:string;route:string;focus:string;steps:string[]}[]};
  journey:
  {eyebrow:string;headline:string;description:string;statementTop:string;statementBottom:string;actionLabel:string;steps:
  {title:string;description:string}[]};
  responsibility:
  {eyebrow:string;headline:string;description:string;reasons:
  {title:string;description:string}[]};
  forms:
  {quoteHeading:string;quoteDescription:string;quoteButton:string;contactHeading:string;contactDescription:string;contactFormHeading:string;contactButton:string;inquiryTypes:
  {value:string;label:string}[]};
  navigation:
  {about:string;services:string;trading:string;coverage:string;journey:string;testimonials:string;team:string;careers:string;contact:string;insights:string;quote:string};
};
const SITE_URL = siteConfig.website;
const SECTION_LABELS: Record<string, string> = {
  brands:'Partners & brands',memberships:'Global network memberships',nexus:'Control tower',about:'About SHL',services:'Services',trading:'Trading products',valueAdded:'Value added services',
  coverage:'Global coverage',journey:'Shipment journey',responsibility:'Responsibility',testimonials:'Testimonials',
  team:'Leadership & team',careers:'Careers',calculator:'Quote calculator',contact:'Contact'
};
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const safeImage = (value: string) => value.startsWith('/') || /^https:\/\//i.test(value);
class ApiError extends Error
{
  constructor(public status: number)
  { super(`Request failed (${status})`); }
}
async function cmsRequest(path: string, init?: RequestInit)
{
  const response = await fetch(`/admin/api/${path}`, { ...init, cache:'no-store', headers:{ 'X-SHL-Admin':'1', ...init?.headers } });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status);
  return json;
}
/** Turns technical failures into short, plain-language messages for the SHL team. */
function friendlyError(cause: unknown, fallback = 'Something went wrong. Please try again.')
{
  if (cause instanceof ApiError)
  {
    if (cause.status === 401 || cause.status === 403) return 'Your admin session was not accepted. Reload and sign in again.';
    if (cause.status === 404) return 'The website manager is not available. Ask your administrator for help.';
    if (cause.status === 409) return 'Someone published a newer version while you were editing. Reload this page to get the latest version, then repeat your changes.';
    return fallback;
  }
  if (cause instanceof TypeError) return 'Could not connect. Check your internet connection and try again.';
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export default function AdminPage()
{
  const [authorized, setAuthorized] = useState(false);
  const [revision, setRevision] = useState('');
  const [draft, setDraft] = useState<CMSFull>(() => clone(seed as CMSFull));
  const [saved, setSaved] = useState(JSON.stringify(seed));
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const dirty = useMemo(() => JSON.stringify(draft) !== saved, [draft, saved]);
  const changeCount = useMemo(() => (dirty ? summarizeChanges(JSON.parse(saved) as CMSFull, draft).length : 0), [dirty, saved, draft]);
  const current = TABS.find((item) => item.id === tab) ?? TABS[0];

  useEffect(() =>
  {
    if (!authorized || !dirty) return;
    const warn = (event: BeforeUnloadEvent) =>
    { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [authorized, dirty]);

  const updateDraft = (edit: (next: CMSFull) => void) =>
  {
    setDraft((previous) =>
    {
      const next = clone(previous);
      edit(next);
      return next;
    });
    setNotice('');
  };
  const updateHero = <K extends keyof CMS['hero']>(key: K, value: CMS['hero'][K]) => updateDraft((next) =>
  { next.hero[key] = value; });
  const updateSettings = <K extends keyof CMS['settings']>(key: K, value: CMS['settings'][K]) => updateDraft((next) =>
  { next.settings[key] = value; });
  const updateSlide = (index: number, key: keyof Slide, value: string | boolean) => updateDraft((next) =>
  { next.hero.slides[index] = { ...next.hero.slides[index], [key]: value }; });
  const moveSlide = (index: number, direction: number) => updateDraft((next) =>
  {
    const to = index + direction; if (to < 0 || to >= next.hero.slides.length) return;
    [next.hero.slides[index], next.hero.slides[to]] = [next.hero.slides[to], next.hero.slides[index]];
  });
  const moveService = (index: number, direction: number) => updateDraft((next) =>
  {
    const to = index + direction; if (to < 0 || to >= next.services.length) return;
    [next.services[index], next.services[to]] = [next.services[to], next.services[index]];
  });

  useEffect(() =>
  {
    let cancelled = false;
    cmsRequest('state').then((state) =>
    {
      if (cancelled) return;
      const content = state.content as CMSFull;
      if (!isCurrentFormat(content)) throw new Error('The website content format is unsupported.');
      setDraft(content);
      setSaved(JSON.stringify(content));
      setRevision(state.revision);
      setAuthorized(true);
    }).catch((cause) =>
    { if (!cancelled) setError(friendlyError(cause)); });
    return () =>
    { cancelled = true; };
  }, []);

  async function save()
  {
    if (!authorized || !dirty) return;
    if (!draft.hero.slides.some((slide) => slide.enabled))
    { setError('Keep at least one slideshow photo enabled.'); setTab('hero'); return; }
    if (draft.hero.slides.some((slide) => !safeImage(slide.image)))
    { setError('A slideshow photo has an invalid link. It must start with / or https://'); setTab('hero'); return; }
    const posts = draft.articles.filter((item)=>item.published);
    if (posts.some((item)=>!item.title.trim()||!item.body.trim()||!(/^[a-z0-9-]+$/.test(item.slug))))
    {
      setError('Each published article needs a title, some text and a web address (lowercase letters, numbers and dashes only).'); setTab('insights'); return;
    }
    if (new Set(posts.map((item)=>item.slug)).size !== posts.length)
    { setError('Two published articles share the same web address. Make each one different.'); setTab('insights'); return; }
    if (draft.partners.some((item)=>item.visible&&(!item.name.trim()||!item.logo.startsWith('/'))))
    {
      setError('Each visible partner needs a name and a logo from the media library.');setTab('partners');return;
    }
    if (draft.team.some((member) => member.visible && (!member.name.trim() || !member.role.trim() || !member.image.trim())))
    { setError('Every visible team member needs a name, role and photo.'); setTab('team'); return; }
    if (draft.team.some((member) => member.email.trim() && !member.email.includes('@')))
    { setError('Check the team email addresses.'); setTab('team'); return; }
    if (draft.testimonials.some((story) => story.visible && (!story.client.trim() || !story.quote.trim() || !story.image.trim())))
    { setError('Every visible testimonial needs a client name, quotation and photo.'); setTab('testimonials'); return; }
    if (!draft.settings.contactEmail.includes('@'))
    { setError('Enter a valid contact email.'); setTab('settings'); return; }
    setError(''); setNotice('');
    setReviewing(true);
  }

  async function publish()
  {
    if (!authorized || !dirty) return;
    setReviewing(false);
    setBusy(true); setError(''); setNotice('');
    try
    {
      const result = await cmsRequest('publish', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ content:draft, baseRevision:revision })
      });
      setRevision(result.revision);
      setSaved(JSON.stringify(draft));
      setNotice('Published to the live website.');
    } catch (cause)
    { setError(friendlyError(cause, 'Publishing did not complete. Your edits are still here, so you can try again.')); }
    finally
    { setBusy(false); }
  }

  function restoreVersion(content: CMSFull, label: string)
  {
    setDraft(clone(content));
    setReviewing(false);
    setTab('overview');
    setNotice(`Loaded the version from ${label}. Review it, then publish to make it live.`);
  }

  async function uploadPhoto(index: number, file?: File)
  {
    if (!file || !authorized) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type))
    { setError('Only JPEG, PNG or WebP photos are accepted.'); return; }
    if (file.size > 3 * 1024 * 1024)
    { setError('Use an optimized image under 3 MB.'); return; }
    setBusy(true); setError(''); setNotice('');
    try
    {
      const result = await cmsRequest('upload', { method:'POST', headers:{'Content-Type':file.type}, body:file });
      updateSlide(index, 'image', result.path);
      setNotice('Photo uploaded. Click Publish changes to show it in the live slideshow.');
    } catch (cause)
    { setError(friendlyError(cause, 'The photo could not be uploaded. Please try again.')); }
    finally
    { setBusy(false); }
  }


  if (!authorized) return <main className={styles.workspace}><p role="status">{error || 'Opening Website Manager…'}</p></main>;

  return (
    <main className={styles.workspace}>
      <aside className={styles.sidebar}>
        <a className={styles.sideBrand} href={SITE_URL}><span className={styles.brandMark}>S</span><span>SHL <small>INTERNATIONAL</small></span></a>
        <nav className={styles.menu} aria-label="Admin sections">
          {NAV_GROUPS.map((group) => <div key={group.title} className={styles.menuGroup}>
            <p className={styles.menuTitle}>{group.title}</p>
            {group.items.filter((item) => item.id !== 'analytics').map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-current={tab === item.id ? 'page' : undefined} className={tab === item.id ? styles.menuActive : ''}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}
          </div>)}
        </nav>
        <div className={styles.sidebarFoot}>
          <div className={styles.onlineDot} />
          <span>Signed in as <strong>SHL team</strong></span>
        </div>
      </aside>
      <div className={styles.main}>
        <header className={styles.topbar}>
          <div>
            <span className={styles.eyebrow}>SHL Website Manager</span>
            <h1>{current.label}</h1>
            <p className={styles.pageHint}>{current.hint}</p>
          </div>
          <div className={styles.topActions}>
            <a href={current.site === undefined ? SITE_URL : SITE_URL + current.site} target="_blank" rel="noopener noreferrer" className={styles.outline}>{current.site === undefined || current.site === '' ? 'View website ↗' : 'See this page ↗'}</a>
            <button type="button" className={styles.primary} onClick={() => void save()} disabled={!dirty || busy}>{busy ? 'Please wait…' : dirty ? 'Review & publish' : 'All changes published ✓'}</button>
          </div>
        </header>
        {error && <div className={styles.error} role="alert">{error} <button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
        {notice && <div className={styles.success} role="status">{notice} <button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}
        {reviewing && (() =>
        {
          const changes = summarizeChanges(JSON.parse(saved) as CMSFull, draft);
          return <section className={styles.reviewPanel} aria-label="Review changes before publishing">
            <h2>Review before publishing</h2>
            <p>{changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'} will go live on the website:` : 'No visible differences found.'}</p>
            <ul className={styles.changeList}>{changes.map((change, index) => <li key={index}><b>{change.area}</b><span>{change.detail}</span></li>)}</ul>
            <div className={styles.reviewActions}>
              <button className={styles.primary} type="button" disabled={busy} onClick={() => void publish()}>Publish now</button>
              <button className={styles.outline} type="button" onClick={() => setReviewing(false)}>Keep editing</button>
            </div>
            <p className={styles.small}>You can return to an earlier version at any time from Version history.</p>
          </section>;
        })()}


        {tab === 'overview' && <AdminOverview draft={draft} unpublishedCount={changeCount} go={setTab} onReview={() => void save()} />}

        {tab === 'hero' && <div className={styles.content}>
          <section className={styles.panel}><div className={styles.panelHead}><div><h2>Hero messaging</h2><p>Worldwide positioning, independent of any origin country.</p></div></div>
            <div className={styles.fieldGrid}>
              <label className={styles.field}>Eyebrow <input value={draft.hero.eyebrow} onChange={(e) => updateHero('eyebrow',e.target.value)} /></label>
              <label className={styles.field}>First headline line <input value={draft.hero.title} onChange={(e) => updateHero('title',e.target.value)} /></label>
              <label className={styles.field}>Highlighted headline <input value={draft.hero.highlight} onChange={(e) => updateHero('highlight',e.target.value)} /></label>
              <label className={styles.field}>Primary button <input value={draft.hero.primaryLabel} onChange={(e) => updateHero('primaryLabel',e.target.value)} /></label>
              <label className={styles.field}>Secondary button <input value={draft.hero.secondaryLabel} onChange={(e) => updateHero('secondaryLabel',e.target.value)} /></label>
              <label className={styles.field}>Slideshow interval (seconds) <input type="number" min="3" max="30" value={draft.hero.interval / 1000} onChange={(e) => updateHero('interval',Math.max(3000,Math.min(30000,Number(e.target.value || 6)*1000)))} /></label>
            </div>
            <label className={styles.field}>Description <textarea rows={3} value={draft.hero.description} onChange={(e) => updateHero('description',e.target.value)} /></label>
            <label className={styles.checkline}><input type="checkbox" checked={draft.hero.autoplay} onChange={(e) => updateHero('autoplay',e.target.checked)} /> Automatically rotate photos (respects reduced motion)</label>
          </section>
          <section className={styles.panel}><div className={styles.panelHead}><div><h2>Background photo gallery</h2><p>Images crossfade behind the same fixed headline. Upload your own photos or use HTTPS image URLs.</p></div><button type="button" className={styles.outline} onClick={() => updateDraft((next) =>
          { next.hero.slides.push({ id:'slide-'+Date.now(),title:'New worldwide route',image:'/hero-bg.webp',alt:'Global freight and logistics',enabled:true }); })}>+ Add photo</button></div>
            <div className={styles.slideList}>
            {draft.hero.slides.map((slide,index) => <article key={slide.id} className={styles.slideEditor}>
              <div className={styles.thumbnail} style={{backgroundImage:safeImage(slide.image) ? `url("${preview(slide.image)}")` : undefined}}><span>{String(index + 1).padStart(2,'0')}</span></div>
              <div className={styles.slideFields}>
                <label className={styles.field}>Slide title <input value={slide.title} onChange={(e) => updateSlide(index,'title',e.target.value)} /></label>
                <label className={styles.field}>Image URL or uploaded path <input value={slide.image} onChange={(e) => updateSlide(index,'image',e.target.value)} /></label>
                <label className={styles.field}>Alt description <input value={slide.alt} onChange={(e) => updateSlide(index,'alt',e.target.value)} /></label>
                <div className={styles.inlineActions}>
                  <label className={styles.upload}>Upload image <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) =>
                  { void uploadPhoto(index,e.target.files?.[0]); e.target.value=''; }} /></label>
                  <label className={styles.checkline}><input type="checkbox" checked={slide.enabled} onChange={(e) => updateSlide(index,'enabled',e.target.checked)}/> Visible</label>
                  <button type="button" onClick={() => moveSlide(index,-1)} disabled={index===0} aria-label="Move slide up">↑</button>
                  <button type="button" onClick={() => moveSlide(index,1)} disabled={index===draft.hero.slides.length-1} aria-label="Move slide down">↓</button>
                  <button type="button" className={styles.delete} onClick={() => updateDraft((next) =>
                  { next.hero.slides.splice(index,1); })} disabled={draft.hero.slides.length===1}>Remove</button>
                </div>
              </div>
            </article>)}
            </div>
            <p className={styles.small}>Uploaded images are stored on the SHL server. Publish your changes to show them in the live slideshow. Use landscape WebP photos under 3 MB.</p>
          </section>
        </div>}

        {(['company','network','pagecopy','value','trading','careers','partners','media','insights'] as Tab[]).includes(tab) && (
          <AdminContent tab={tab} draft={draft} updateDraft={updateDraft} busy={busy} setBusy={setBusy} setError={setError} setNotice={setNotice} />
        )}
        {tab === 'services' && <div className={styles.content}><section className={styles.panel}><div className={styles.panelHead}><div><h2>Global services</h2><p>Choose which freight and supply-chain solutions appear on the website.</p></div><button className={styles.outline} type="button" onClick={() => updateDraft((next) =>
        { next.services.push({id:'service-'+Date.now(),title:'New service',description:'Describe the worldwide solution offered.',enabled:true}); })}>+ Add service</button></div>
          <div className={styles.editorList}>{draft.services.map((service,index) => <div className={styles.itemEditor} key={service.id}>
            <div className={styles.itemNumber}>{String(index+1).padStart(2,'0')}</div>
            <div className={styles.itemBody}><label className={styles.field}>Name <input value={service.title} onChange={(e) => updateDraft((next) =>
            { next.services[index].title=e.target.value; })}/></label><label className={styles.field}>Description <textarea rows={2} value={service.description} onChange={(e) => updateDraft((next) =>
            { next.services[index].description=e.target.value; })}/></label>
            <div className={styles.inlineActions}><label className={styles.checkline}><input type="checkbox" checked={service.enabled} onChange={(e) => updateDraft((next) =>
            { next.services[index].enabled=e.target.checked; })}/> Visible</label><button type="button" onClick={() => moveService(index,-1)} disabled={index===0}>↑ Move up</button><button type="button" onClick={() => moveService(index,1)} disabled={index===draft.services.length-1}>↓ Move down</button><button type="button" className={styles.delete} onClick={() => updateDraft((next) =>
            {next.services.splice(index,1);})}>Remove</button></div></div>
          </div>)}</div>
        </section></div>}

        {tab === 'history' && <AdminHistory onRestore={restoreVersion} setError={setError} />}
        {(tab === 'team' || tab === 'testimonials') &&<AdminPeople tab={tab} draft={draft} updateDraft={updateDraft} busy={busy} setBusy={setBusy} setError={setError} setNotice={setNotice} />}

        {tab === 'sections' && <div className={styles.content}><section className={styles.panel}><div className={styles.panelHead}><div><h2>Homepage visibility</h2><p>Hide unfinished or outdated sections without changing source code.</p></div></div>
          <div className={styles.sectionGrid}>{Object.entries(draft.sections).map(([key,enabled]) => <label key={key} className={styles.sectionItem}><span><strong>{SECTION_LABELS[key] ?? key}</strong><small>{enabled?'Displayed on website':'Hidden from website'}</small></span><input aria-label={`Show ${SECTION_LABELS[key] ?? key}`} type="checkbox" checked={enabled} onChange={(e)=> updateDraft((next)=>
          {next.sections[key]=e.target.checked;})}/></label>)}</div>
        </section></div>}

        {tab === 'settings' && <div className={styles.content}><section className={styles.panel}><div className={styles.panelHead}><div><h2>Company identity</h2><p>Website-wide branding, organic search summary and contact details.</p></div></div>
          <div className={styles.fieldGrid}>
            <label className={styles.field}>Brand tagline<input value={draft.settings.tagline} onChange={(e)=>updateSettings('tagline',e.target.value)}/></label>
            <label className={styles.field}>Public contact email<input type="email" value={draft.settings.contactEmail} onChange={(e)=>updateSettings('contactEmail',e.target.value)}/></label>
            <label className={styles.field}>Public phone number<input value={draft.settings.contactPhone} onChange={(e)=>updateSettings('contactPhone',e.target.value)}/></label>
            <label className={styles.field}>WhatsApp number<input value={draft.settings.whatsapp} onChange={(e)=>updateDraft((d)=>
            {d.settings.whatsapp=e.target.value;})}/></label>
            <label className={styles.field}>Office address<input value={draft.settings.contactAddress} onChange={(e)=>updateDraft((d)=>
            {d.settings.contactAddress=e.target.value;})}/></label>
            <label className={styles.field}>Office hours<input value={draft.settings.officeHours} onChange={(e)=>updateDraft((d)=>
            {d.settings.officeHours=e.target.value;})}/></label>
            <label className={styles.field}>Timezone<input value={draft.settings.timezone} onChange={(e)=>updateDraft((d)=>
            {d.settings.timezone=e.target.value;})}/></label>
            <label className={styles.field}>Facebook page<input value={draft.settings.facebook} onChange={(e)=>updateDraft((d)=>
            {d.settings.facebook=e.target.value;})}/></label>
            <label className={styles.field}>LinkedIn profile<input value={draft.settings.linkedin} onChange={(e)=>updateDraft((d)=>
            {d.settings.linkedin=e.target.value;})}/></label>
            <label className={styles.field}>Instagram profile<input value={draft.settings.instagram} onChange={(e)=>updateDraft((d)=>
            {d.settings.instagram=e.target.value;})}/></label>
          </div>
          <label className={styles.field}>Footer brand introduction<textarea rows={3} value={draft.settings.footerDescription} onChange={(e)=>updateDraft((d)=>
          {d.settings.footerDescription=e.target.value;})}/></label>
          <label className={styles.field}>Search engine meta description<textarea rows={3} maxLength={300} value={draft.settings.metaDescription} onChange={(e)=>updateSettings('metaDescription',e.target.value)}/></label>
          <label className={styles.field}>Announcement (reserved for a future banner)<textarea rows={2} value={draft.settings.announcement} onChange={(e)=>updateSettings('announcement',e.target.value)}/></label>
          <p className={styles.small}>Business addresses, subsidiary details and verified social profiles remain in <code>config/site.ts</code> pending verified updates.</p>
        </section></div>}

        {tab === 'integrations' && <div className={styles.content}>
          <section className={styles.panel}><div className={styles.panelHead}><div><h2>How publishing works</h2><p>Nothing you edit goes live until you publish it.</p></div></div>
            <ol className={styles.steps}>
              <li><strong>Edit</strong><span>Change text, photos, team, news and more in any section. Your edits stay private until you publish.</span></li>
              <li><strong>Review</strong><span>Click “Review &amp; publish” to see a clear list of everything that will change.</span></li>
              <li><strong>Publish</strong><span>Confirm, and the update appears on the live website within a few minutes.</span></li>
              <li><strong>Undo if needed</strong><span>Open “Version history” to load an earlier version and publish it again.</span></li>
            </ol>
          </section>
          <section className={styles.panel}><div className={styles.panelHead}><div><h2>Customer enquiries</h2><p>Where messages from the website forms are delivered.</p></div></div>
            <ul className={styles.statusList}>
              <li><span>Contact form</span><b className={siteConfig.forms.contactEndpoint ? styles.statusOn : styles.statusOff}>{siteConfig.forms.contactEndpoint ? 'Connected' : 'Not connected'}</b></li>
              <li><span>Quote request form</span><b className={siteConfig.forms.quoteEndpoint ? styles.statusOn : styles.statusOff}>{siteConfig.forms.quoteEndpoint ? 'Connected' : 'Not connected'}</b></li>
            </ul>
            <p className={styles.small}>Enquiries are delivered by your form service and are not stored on this website. {(!siteConfig.forms.contactEndpoint || !siteConfig.forms.quoteEndpoint) && 'A form that shows “Not connected” cannot deliver messages yet. Ask your administrator to connect it.'}</p>
          </section>
          <section className={styles.panel}><div className={styles.panelHead}><div><h2>Need help?</h2><p>Questions about access, keys or something that looks wrong.</p></div></div>
            <p className={styles.muted}>Contact your SHL website administrator if you need access. Close private browser windows when you finish on a shared computer.</p>
          </section>
        </div>}
        {dirty && !reviewing && <div className={styles.saveBar} role="region" aria-label="Unpublished changes">
          <span><i aria-hidden="true" />{changeCount} unpublished change{changeCount === 1 ? '' : 's'}</span>
          <div>
            <button type="button" className={styles.ghost} onClick={() =>
            { if (window.confirm('Discard all unpublished changes and go back to the live version?'))
            { setDraft(JSON.parse(saved) as CMSFull); setNotice('Your unpublished changes were discarded.'); } }}>Discard</button>
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void save()}>Review &amp; publish</button>
          </div>
        </div>}
      </div>
    </main>
  );
}
