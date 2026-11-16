


export type EventName = 'page_view' | 'section_view' | 'engagement' | 'nav_click' | 'cta_click' | 'product_click' | 'outbound_click' | 'form_submit' | 'heartbeat';

export type Props = Record<string, string | number | null | undefined>;

export type Identity =
{ visitorId: string; sessionId: string };

export type WireEvent =
{ event: EventName; properties: Record<string, string | number>; timestamp: string };

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** Allowed property names only; strings are trimmed and length limited, empty values are dropped. */
const ALLOWED = new Set([
  'path', 'referrer_domain', 'channel', 'utm_source', 'utm_medium', 'utm_campaign', 'is_landing',
  'device_type', 'browser', 'os', 'section', 'label', 'target', 'host', 'form', 'duration_ms', 'max_scroll', 'page_title',
]);

export function cleanProps(props: Props): Record<string, string | number>
{
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(props))
  {
    if (!ALLOWED.has(key) || value === null || value === undefined) continue;
    if (typeof value === 'number')
    {
      if (Number.isFinite(value)) out[key] = Math.round(value);
    } else
    {
      const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
      if (text) out[key] = text;
    }
  }
  return out;
}

/** Strips the query string and fragment so only the page path is ever recorded. */
export function pathOnly(pathname: string): string
{
  const path = pathname.split(/[?#]/)[0].slice(0, 200);
  return path.startsWith('/') ? path : `/${path}`;
}

export function buildEvent(name: EventName, props: Props, now = new Date()): WireEvent
{
  return { event: name, properties: cleanProps(props), timestamp: now.toISOString() };
}

export function buildBatchBody(apiKey: string, identity: Identity, events: WireEvent[]): string | null
{
  if (!apiKey || !ID.test(identity.visitorId) || !ID.test(identity.sessionId) || events.length === 0) return null;
  return JSON.stringify({
    api_key: apiKey,
    batch: events.map((item) => ({
      event: item.event,
      timestamp: item.timestamp,
      properties: {
        ...item.properties,
        distinct_id: identity.visitorId,
        session_id: identity.sessionId,
        $process_person_profile: false,
        $lib: 'shl-site',
      },
    })),
  });
}

/** Scroll depth rounded to the nearest 10% so the number is stable and cheap to chart. */
export function scrollDepth(scrollTop: number, viewport: number, pageHeight: number): number
{
  if (pageHeight <= 0) return 0;
  const percent = ((scrollTop + viewport) / pageHeight) * 100;
  return Math.max(0, Math.min(100, Math.round(percent / 10) * 10));
}

/** Social network classification for outbound links (host only, never the full URL). */
export function outboundHost(href: string, ownHost: string): string | null
{
  try
  {
    const url = new URL(href, `https://${ownHost}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host === ownHost.toLowerCase().replace(/^www\./, '') ? null : host.slice(0, 100);
  } catch
  {
    return null;
  }
}





export type ClickInfo =
{
  href: string | null;
  text: string;
  inNav: boolean;
  sectionId: string | null;
  ownHost: string;
};

const PRODUCT_SECTIONS = new Set(['services', 'trading-products', 'trading-catalog', 'value-added-services', 'coverage', 'nexus']);

const tidy = (text: string, max = 60) => text.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

function internalTarget(href: string, ownHost: string): string | undefined
{
  try
  {
    const url = new URL(href, `https://${ownHost}`);
    return url.pathname + (url.hash || '');
  } catch
  {
    return undefined;
  }
}

export function classifyClick(info: ClickInfo):
{ event: EventName; props: Props } | null
{
  const label = tidy(info.text);
  const href = (info.href ?? '').trim();


  if (/^tel:/i.test(href)) return { event: 'cta_click', props: { label: label || 'Phone', target: 'tel' } };
  if (/^mailto:/i.test(href)) return { event: 'cta_click', props: { label: label || 'Email', target: 'mailto' } };

  const host = href ? outboundHost(href, info.ownHost) : null;
  if (host) return { event: 'outbound_click', props: { host, label } };

  if (info.inNav && href) return label ? { event: 'nav_click', props: { label, target: internalTarget(href, info.ownHost) } } : null;

  if (label && href && (/#quote\b/.test(href) || /\/contact\b/.test(href)))
  {
    return { event: 'cta_click', props: { label, target: internalTarget(href, info.ownHost) } };
  }

  if (label && info.sectionId && PRODUCT_SECTIONS.has(info.sectionId))
  {
    return { event: 'product_click', props: { section: info.sectionId, label } };
  }
  return null;
}
