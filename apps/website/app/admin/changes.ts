import type { CMSFull } from './page';

export type Change =
{ area: string; detail: string };

const AREA_LABELS: Record<string, string> = {
  settings: 'Brand, contact & SEO', hero: 'Hero & slideshow', services: 'Services', sections: 'Site sections',
  about: 'Company & about', coverage: 'Global coverage', nexus: 'Control tower', journey: 'Shipment journey',
  responsibility: 'Why choose SHL', forms: 'Forms text', navigation: 'Navigation labels', valueAddedIntro: 'Value-added intro',
  valueAdded: 'Value-added services', careersIntro: 'Careers intro', careers: 'Job openings',
  partners: 'Partners & brands',
  articles: 'News & insights', trading: 'Trading products', team: 'Team members', testimonials: 'Testimonials',
};

const ID_KEYS = ['id', 'slug', 'email', 'client', 'name', 'title'] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function itemKey(item: unknown): string | null
{
  if (!isRecord(item)) return null;
  for (const key of ID_KEYS) if (typeof item[key] === 'string' && item[key]) return String(item[key]);
  return null;
}

function itemName(item: unknown): string
{
  if (!isRecord(item)) return 'item';
  for (const key of ['name', 'title', 'client', 'label']) if (typeof item[key] === 'string' && item[key]) return String(item[key]);
  return itemKey(item) ?? 'item';
}

function describeArray(before: unknown[], after: unknown[]): string[]
{
  const keyed = [...before, ...after].every((item) => itemKey(item) !== null);
  if (!keyed) return same(before, after) ? [] : [`${after.length} entries (was ${before.length})`];
  const beforeMap = new Map(before.map((item) => [itemKey(item)!, item]));
  const afterMap = new Map(after.map((item) => [itemKey(item)!, item]));
  const lines: string[] = [];
  for (const [key, item] of afterMap) if (!beforeMap.has(key)) lines.push(`Added “${itemName(item)}”`);
  for (const [key, item] of beforeMap) if (!afterMap.has(key)) lines.push(`Removed “${itemName(item)}”`);
  for (const [key, item] of afterMap)
  {
    const old = beforeMap.get(key);
    if (old !== undefined && !same(old, item)) lines.push(`Edited “${itemName(item)}”`);
  }
  if (!lines.length && !same(before, after)) lines.push('Reordered');
  return lines;
}

function describeValue(before: unknown, after: unknown): string[]
{
  if (Array.isArray(before) && Array.isArray(after)) return describeArray(before, after);
  if (isRecord(before) && isRecord(after))
  {
    const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !same(before[key], after[key]));
    return fields.length ? [`Changed: ${fields.join(', ')}`] : [];
  }
  return same(before, after) ? [] : ['Changed'];
}

/** Human-readable list of what differs between the live version and the draft. */
export function summarizeChanges(before: CMSFull, after: CMSFull): Change[]
{
  const out: Change[] = [];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const key of keys)
  {
    const area = AREA_LABELS[key] ?? key;
    for (const detail of describeValue((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key])) out.push({ area, detail });
  }
  return out;
}

export function decodeBase64(value: string): string
{
  const binary = atob(value.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** True when a loaded file has the shape this admin and website expect. */
export function isCurrentFormat(content: Partial<CMSFull> | null | undefined): content is CMSFull
{
  return !!content && content.version === 1 && Array.isArray(content.services) && Array.isArray(content.hero?.slides)
    && Array.isArray(content.team) && Array.isArray(content.testimonials)
    && Array.isArray(content.partners) && Array.isArray(content.valueAdded) && Array.isArray(content.careers);
}
