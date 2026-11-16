

export type Channel = 'campaign' | 'direct' | 'search' | 'social' | 'referral';

const SEARCH = /(^|\.)(google|bing|yahoo|duckduckgo|baidu|yandex|ecosia|naver)\./i;
const SOCIAL = /(facebook|instagram|linkedin|twitter|(^|\.)x\.com$|t\.co$|youtube|whatsapp|wechat|weibo|pinterest|reddit|telegram)/i;

/** Hostname of the referring site, or null for direct visits and internal navigation. */
export function referrerDomain(referrer: string | null | undefined, ownHost: string): string | null
{
  if (!referrer) return null;
  try
  {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    return host && host !== ownHost.toLowerCase().replace(/^www\./, '') ? host.slice(0, 100) : null;
  } catch
  {
    return null;
  }
}

export function classifyChannel(domain: string | null, utm:
{ medium?: string | null; campaign?: string | null }): Channel
{
  if (utm.medium || utm.campaign) return 'campaign';
  if (!domain) return 'direct';
  if (SEARCH.test(domain)) return 'search';
  if (SOCIAL.test(domain)) return 'social';
  return 'referral';
}

const clean = (value: string | null) => (value ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) || null : null);

export function readUtm(search: string)
{
  const params = new URLSearchParams(search);
  return { source: clean(params.get('utm_source')), medium: clean(params.get('utm_medium')), campaign: clean(params.get('utm_campaign')) };
}
