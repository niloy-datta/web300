'use client';

import { siteConfig } from '@/config/site';
import type { CMSFull } from './page';
import type { Tab } from './nav';
import styles from './admin.module.css';

type Props =
{
  draft: CMSFull;
  unpublishedCount: number;
  go: (tab: Tab) => void;
  onReview: () => void;
};

type Check =
{ level: 'attention' | 'info' | 'ok'; title: string; detail: string; action?:
{ label: string; run: () => void } };

const SECTION_NAMES: Record<string, string> = {
  brands: 'Partner strip', nexus: 'Control tower', about: 'About', services: 'Services', trading: 'Trading products',
  valueAdded: 'Value-added services', coverage: 'Global coverage', journey: 'How it works', responsibility: 'Why choose SHL',
  testimonials: 'Testimonials', team: 'Team', careers: 'Careers', calculator: 'Quote form', contact: 'Contact',
};

const TASKS:
{ label: string; text: string; tab: Tab }[] = [
  { label: 'Change the home page banner', text: 'Headline, buttons and slideshow photos', tab: 'hero' },
  { label: 'Add a team member', text: 'Name, role, photo and contact', tab: 'team' },
  { label: 'Post a news article', text: 'Publish an update on the Insights page', tab: 'insights' },
  { label: 'Update contact details', text: 'Phone, email, address and social links', tab: 'settings' },
  { label: 'Add an open vacancy', text: 'Show a new job on the Careers page', tab: 'careers' },
  { label: 'Upload a photo', text: 'Add to the photo library', tab: 'media' },
];

const pad = (value: number) => String(value).padStart(2, '0');

export default function AdminOverview({ draft, unpublishedCount, go, onReview }: Props)
{
  const slides = draft.hero.slides.filter((slide) => slide.enabled).length;
  const team = draft.team.filter((member) => member.visible).length;
  const stories = draft.testimonials.filter((story) => story.visible && story.quote.trim()).length;
  const jobs = draft.careers.filter((job) => job.visible).length;
  const articles = draft.articles.filter((post) => post.published).length;
  const partners = draft.partners.filter((brand) => brand.visible).length;
  const hidden = Object.entries(draft.sections).filter(([, shown]) => !shown).map(([key]) => SECTION_NAMES[key] ?? key);
  const formsReady = !!siteConfig.forms.contactEndpoint && !!siteConfig.forms.quoteEndpoint;
  const contactReady = !!draft.settings.contactEmail.trim() && !!draft.settings.contactPhone.trim() && !!draft.settings.contactAddress.trim();

  const checks: Check[] = [
    unpublishedCount > 0
      ? { level: 'attention', title: `${unpublishedCount} unpublished change${unpublishedCount === 1 ? '' : 's'}`, detail: 'Your edits are saved here but visitors cannot see them yet.', action: { label: 'Review & publish', run: onReview } }
      : { level: 'ok', title: 'Everything is published', detail: 'The live website matches what you see here.' },
    formsReady
      ? { level: 'ok', title: 'Customer forms are connected', detail: 'Contact and quote requests are being delivered.' }
      : { level: 'attention', title: 'Customer forms are not connected', detail: 'Messages from the Contact or Quote form cannot be delivered yet.', action: { label: 'See details', run: () => go('integrations') } },
    contactReady
      ? { level: 'ok', title: 'Contact details are complete', detail: 'Email, phone and address are filled in.' }
      : { level: 'attention', title: 'Contact details are incomplete', detail: 'Add an email, phone number and address so customers can reach you.', action: { label: 'Fix now', run: () => go('settings') } },
    slides >= 2
      ? { level: 'ok', title: `${slides} slideshow photos are active`, detail: 'The home page banner rotates between them.' }
      : { level: 'attention', title: 'Add more slideshow photos', detail: `Only ${slides} photo${slides === 1 ? ' is' : 's are'} active. Two or more looks best.`, action: { label: 'Open slideshow', run: () => go('hero') } },
    stories > 0
      ? { level: 'ok', title: `${stories} customer testimonial${stories === 1 ? '' : 's'} showing`, detail: 'Shown on the Testimonials page and home page.' }
      : { level: 'info', title: 'No testimonials are showing', detail: 'Add an approved customer quotation to build trust.', action: { label: 'Add one', run: () => go('testimonials') } },
    articles > 0
      ? { level: 'ok', title: `${articles} article${articles === 1 ? '' : 's'} published`, detail: 'Visible on the Insights page.' }
      : { level: 'info', title: 'No articles published yet', detail: 'The Insights page will say new articles are on the way.', action: { label: 'Write one', run: () => go('insights') } },
    jobs > 0
      ? { level: 'ok', title: `${jobs} open vacanc${jobs === 1 ? 'y' : 'ies'}`, detail: 'Shown on the Careers page.' }
      : { level: 'info', title: 'No open vacancies', detail: 'The Careers page will show no openings.', action: { label: 'Manage careers', run: () => go('careers') } },
  ];
  if (hidden.length) checks.push({ level: 'info', title: `${hidden.length} section${hidden.length === 1 ? ' is' : 's are'} hidden`, detail: hidden.join(', '), action: { label: 'Review', run: () => go('sections') } });

  const order = { attention: 0, info: 1, ok: 2 } as const;
  const sorted = [...checks].sort((a, b) => order[a.level] - order[b.level]);
  const needs = sorted.filter((check) => check.level === 'attention').length;

  const glance = [
    { label: 'Slideshow photos', value: slides, tab: 'hero' as Tab },
    { label: 'Services', value: draft.services.filter((item) => item.enabled).length, tab: 'services' as Tab },
    { label: 'Team members', value: team, tab: 'team' as Tab },
    { label: 'Testimonials', value: stories, tab: 'testimonials' as Tab },
    { label: 'Partner logos', value: partners, tab: 'partners' as Tab },
    { label: 'Open vacancies', value: jobs, tab: 'careers' as Tab },
  ];

  return <div className={styles.content}>
    <div className={styles.welcome}>
      <span className={styles.eyebrow}>Welcome</span>
      <h2>{needs ? `${needs} thing${needs === 1 ? '' : 's'} need${needs === 1 ? 's' : ''} your attention` : 'Your website is in great shape'}</h2>
      <p>Pick a section on the left to edit it. Your changes stay private until you review and publish them.</p>
    </div>

    <section className={styles.panel}>
      <div className={styles.panelHead}><div><h2>Website health</h2><p>A quick check of what visitors will see.</p></div></div>
      <ul className={styles.healthList}>
        {sorted.map((check) => <li key={check.title} className={`${styles.health} ${styles[`health_${check.level}`]}`}>
          <span className={styles.healthIcon} aria-hidden="true">{check.level === 'ok' ? '✓' : check.level === 'attention' ? '!' : 'i'}</span>
          <div><strong>{check.title}</strong><span>{check.detail}</span></div>
          {check.action && <button type="button" onClick={check.action.run}>{check.action.label}</button>}
        </li>)}
      </ul>
    </section>

    <section className={styles.panel}>
      <div className={styles.panelHead}><div><h2>At a glance</h2><p>What is currently showing on the website.</p></div></div>
      <div className={styles.glance}>
        {glance.map((item) => <button key={item.label} type="button" onClick={() => go(item.tab)}><strong>{pad(item.value)}</strong><span>{item.label}</span></button>)}
      </div>
    </section>

    <section className={styles.panel}>
      <div className={styles.panelHead}><div><h2>Common tasks</h2><p>The things you will do most often.</p></div></div>
      <div className={styles.taskGrid}>
        {TASKS.map((task) => <button key={task.label} type="button" onClick={() => go(task.tab)}><strong>{task.label} →</strong><span>{task.text}</span></button>)}
      </div>
    </section>
  </div>;
}
