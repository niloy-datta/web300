

import { classifyChannel, readUtm, referrerDomain, type Channel } from './channel';
import { buildBatchBody, buildEvent, classifyClick, pathOnly, scrollDepth, type EventName, type Identity, type Props, type WireEvent } from './payload';
import { parseUserAgent } from './ua';

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? '';
const HOST = (process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com').replace(/\/$/, '');

/** True when the site has been given a PostHog project key at build time. */
export const analyticsConfigured = KEY.length > 0;

const VISITOR_KEY = 'shl-vid';
const SESSION_KEY = 'shl-sid';
const SESSION_IDLE_MS = 30 * 60 * 1000;
const SECTION_MIN_MS = 1000;
const MAX_HEARTBEATS = 20;

type SessionRecord =
{ id: string; last: number; channel: Channel; referrer: string | null; utm:
{ source: string | null; medium: string | null; campaign: string | null }; landed: boolean };
type SectionTimer =
{ since: number | null; ms: number };
type PageState =
{
  path: string;
  visibleSince: number | null;
  activeMs: number;
  maxScroll: number;
  sections: Map<string, SectionTimer>;
  observer: IntersectionObserver | null;
  heartbeat: number | null;
  heartbeats: number;
  startTimer: number | null;
};

let active = false;
let queue: WireEvent[] = [];
let flushTimer: number | null = null;
let page: PageState | null = null;
let scrollFrame = 0;
let lastClick = { key: '', at: 0 };
const cleanups: Array<() => void> = [];

const isAdminPath = (path: string) => path === '/admin' || path.startsWith('/admin/');
const ownHost = () => window.location.hostname;

function newId()
{
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function visitorId(): string
{
  try
  {
    const stored = localStorage.getItem(VISITOR_KEY);
    if (stored && /^[A-Za-z0-9-]{8,64}$/.test(stored)) return stored;
    const id = newId();
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch
  {
    return newId();
  }
}

function session(): SessionRecord
{
  const now = Date.now();
  try
  {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw)
    {
      const record = JSON.parse(raw) as SessionRecord;
      if (record.id && now - record.last < SESSION_IDLE_MS)
      {
        record.last = now;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(record));
        return record;
      }
    }
  } catch
  { /* start a fresh session */ }
  const domain = referrerDomain(document.referrer, ownHost());
  const utm = readUtm(window.location.search);
  const record: SessionRecord = { id: newId(), last: now, channel: classifyChannel(domain, utm), referrer: domain, utm, landed: false };
  try
  { sessionStorage.setItem(SESSION_KEY, JSON.stringify(record)); } catch
  {              }
  return record;
}

function saveSession(record: SessionRecord)
{
  try
  { sessionStorage.setItem(SESSION_KEY, JSON.stringify(record)); } catch
  {              }
}

function identity(): Identity
{
  return { visitorId: visitorId(), sessionId: session().id };
}

function flush(useBeacon = false)
{
  if (flushTimer !== null)
  { window.clearTimeout(flushTimer); flushTimer = null; }
  if (!queue.length) return;
  const body = buildBatchBody(KEY, identity(), queue);
  queue = [];
  if (!body) return;
  const url = `${HOST}/batch/`;
  try
  {
    if (useBeacon && navigator.sendBeacon)
    {
      navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
      return;
    }
    // text/plain avoids a CORS preflight request.
    void fetch(url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => undefined);
  } catch
  {                                           }
}

function capture(name: EventName, props: Props)
{
  if (!active) return;
  queue.push(buildEvent(name, props));
  if (queue.length >= 10) flush();
  else if (flushTimer === null) flushTimer = window.setTimeout(() => flush(), 2000);
}



function observeSections(state: PageState)
{
  if (!('IntersectionObserver' in window)) return;
  state.observer = new IntersectionObserver((entries) =>
  {
    const now = Date.now();
    for (const entry of entries)
    {
      const id = (entry.target as HTMLElement).id;
      if (!id) continue;
      const timer = state.sections.get(id) ?? { since: null, ms: 0 };
      if (entry.intersectionRatio >= 0.4 && document.visibilityState === 'visible')
      {
        if (timer.since === null) timer.since = now;
      } else if (timer.since !== null)
      {
        timer.ms += now - timer.since;
        timer.since = null;
      }
      state.sections.set(id, timer);
    }
  }, { threshold: [0, 0.4] });
  document.querySelectorAll<HTMLElement>('main section[id], section[id]').forEach((element) => state.observer?.observe(element));
}

function pauseTimers(state: PageState, now: number)
{
  if (state.visibleSince !== null)
  { state.activeMs += now - state.visibleSince; state.visibleSince = null; }
  for (const timer of state.sections.values()) if (timer.since !== null)
  { timer.ms += now - timer.since; timer.since = null; }
}

function closePage(useBeacon = false)
{
  const state = page;
  if (!state) return;
  page = null;
  const now = Date.now();
  pauseTimers(state, now);
  if (state.startTimer !== null) window.clearTimeout(state.startTimer);
  if (state.heartbeat !== null) window.clearInterval(state.heartbeat);
  state.observer?.disconnect();
  if (state.activeMs >= 500) capture('engagement', { path: state.path, duration_ms: Math.min(state.activeMs, 86_400_000), max_scroll: state.maxScroll });
  for (const [id, timer] of state.sections) if (timer.ms >= SECTION_MIN_MS) capture('section_view', { path: state.path, section: id, duration_ms: Math.min(timer.ms, 86_400_000) });
  flush(useBeacon);
}

function updateScroll()
{
  scrollFrame = 0;
  if (!page) return;
  const root = document.documentElement;
  page.maxScroll = Math.max(page.maxScroll, scrollDepth(window.scrollY, window.innerHeight, root.scrollHeight));
}

/** Records a page view for the current route. Safe to call repeatedly: the same path is counted once. */
export function trackPageView(pathname: string)
{
  if (!active || typeof window === 'undefined') return;
  const path = pathOnly(pathname);
  if (isAdminPath(path))
  { closePage(); return; }
  if (page && page.path === path) return;
  closePage();

  const record = session();
  const agent = parseUserAgent(navigator.userAgent);
  const isLanding = !record.landed;
  if (isLanding)
  { record.landed = true; saveSession(record); }

  const state: PageState = {
    path, visibleSince: document.visibilityState === 'visible' ? Date.now() : null, activeMs: 0, maxScroll: 0,
    sections: new Map(), observer: null, heartbeat: null, heartbeats: 0, startTimer: null,
  };
  page = state;

  capture('page_view', {
    path, channel: record.channel, referrer_domain: record.referrer, utm_source: record.utm.source, utm_medium: record.utm.medium,
    utm_campaign: record.utm.campaign, is_landing: isLanding ? 1 : 0, device_type: agent.device, browser: agent.browser, os: agent.os,
  });

  state.startTimer = window.setTimeout(() =>
  { state.startTimer = null; if (page === state)
  { observeSections(state); updateScroll(); } }, 400);
  state.heartbeat = window.setInterval(() =>
  {
    if (page === state && document.visibilityState === 'visible' && state.heartbeats < MAX_HEARTBEATS)
    { state.heartbeats += 1; capture('heartbeat', { path }); }
  }, 60_000);
}

/** Records that a contact or quote form was sent. Only the form type is stored, never what was typed. */
export function trackConversion(form: 'contact' | 'quote')
{
  if (!active || !page) return;
  capture('form_submit', { path: page.path, form });
  flush();
}



function onClick(event: MouseEvent)
{
  if (!page || !(event.target instanceof Element)) return;
  const control = event.target.closest('a[href], button, summary, [role="tab"]');
  if (!control) return;
  const anchor = control.closest('a[href]');
  const href = anchor?.getAttribute('href') ?? null;
  const info = classifyClick({
    href, text: control.getAttribute('aria-label') || control.textContent || '',
    inNav: !!control.closest('nav, header'), sectionId: control.closest('section[id]')?.id ?? null, ownHost: ownHost(),
  });
  if (!info) return;
  const key = `${info.event}:${info.props.label ?? info.props.host ?? ''}`;
  const now = Date.now();
  if (key === lastClick.key && now - lastClick.at < 600) return;
  lastClick = { key, at: now };
  capture(info.event, { ...info.props, path: page.path });
}

function onVisibility()
{
  if (!page) return;
  const now = Date.now();
  if (document.visibilityState === 'hidden')
  { pauseTimers(page, now); flush(true); }
  else page.visibleSince = now;
}

function onScroll()
{
  if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateScroll);
}

function listen(target: Window | Document, type: string, handler: EventListener, options?: AddEventListenerOptions)
{
  target.addEventListener(type, handler, options);
  cleanups.push(() => target.removeEventListener(type, handler, options));
}

/** Starts tracking. Does nothing for bots, automated browsers or when not configured. */
export function startTracking()
{
  if (active || !analyticsConfigured || typeof window === 'undefined') return;
  const agent = parseUserAgent(navigator.userAgent);
  if (agent.bot || navigator.webdriver) return;
  active = true;
  listen(document, 'click', onClick as EventListener, { capture: true });
  listen(document, 'visibilitychange', onVisibility);
  listen(window, 'scroll', onScroll, { passive: true });
  listen(window, 'pagehide', () => closePage(true));
}

/** Stops tracking and forgets the anonymous identifiers stored in this browser. */
export function stopTracking(forget = false)
{
  if (page)
  { page.observer?.disconnect(); if (page.heartbeat !== null) window.clearInterval(page.heartbeat); if (page.startTimer !== null) window.clearTimeout(page.startTimer); }
  page = null;
  active = false;
  queue = [];
  if (flushTimer !== null)
  { window.clearTimeout(flushTimer); flushTimer = null; }
  while (cleanups.length) cleanups.pop()?.();
  if (forget)
  {
    try
    { localStorage.removeItem(VISITOR_KEY); sessionStorage.removeItem(SESSION_KEY); } catch
    {              }
  }
}
