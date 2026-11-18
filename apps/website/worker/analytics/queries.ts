



export type Range =
{ from: string; to: string };

export type ReportInput =
{
  report: string;
  range: Range;
  bucket?: unknown;
  dimension?: unknown;
  limit?: unknown;
  offset?: unknown;
  type?: unknown;
  session?: unknown;
};

const EVENT_NAMES = ['page_view', 'section_view', 'engagement', 'nav_click', 'cta_click', 'product_click', 'outbound_click', 'form_submit'] as const;
const SESSION_ID = /^[A-Za-z0-9-]{8,64}$/;

/** HogQL date-time literal from an ISO string (UTC). */
export function hogTime(iso: string): string
{
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date');
  return `toDateTime('${date.toISOString().slice(0, 19).replace('T', ' ')}')`;
}

const within = (range: Range) => `timestamp >= ${hogTime(range.from)} and timestamp < ${hogTime(range.to)}`;
const clamp = (value: unknown, min: number, max: number, fallback: number) => Math.min(Math.max(Math.trunc(Number(value)) || fallback, min), max);


type Dimension =
{ event: string; label: string; extra: string; landing?: boolean };
const DIMENSIONS: Record<string, Dimension> = {
  path: { event: 'page_view', label: 'properties.path', extra: 'null' },
  landing: { event: 'page_view', label: 'properties.path', extra: 'null', landing: true },
  channel: { event: 'page_view', label: 'properties.channel', extra: 'null', landing: true },
  referrer: { event: 'page_view', label: 'properties.referrer_domain', extra: 'null', landing: true },
  campaign: { event: 'page_view', label: 'properties.utm_campaign', extra: 'null', landing: true },
  country: { event: 'page_view', label: 'properties.$geoip_country_name', extra: 'any(properties.$geoip_country_code)' },
  region: { event: 'page_view', label: 'properties.$geoip_subdivision_1_name', extra: 'any(properties.$geoip_country_code)' },
  city: { event: 'page_view', label: 'properties.$geoip_city_name', extra: 'any(properties.$geoip_country_code)' },
  device: { event: 'page_view', label: 'properties.device_type', extra: 'null' },
  browser: { event: 'page_view', label: 'properties.browser', extra: 'null' },
  os: { event: 'page_view', label: 'properties.os', extra: 'null' },
  section: { event: 'section_view', label: 'properties.section', extra: 'round(avg(toFloat(properties.duration_ms)))' },
  depth: { event: 'engagement', label: 'properties.path', extra: 'round(avg(toFloat(properties.max_scroll)))' },
  cta: { event: 'cta_click', label: 'properties.label', extra: 'null' },
  nav: { event: 'nav_click', label: 'properties.label', extra: 'null' },
  product: { event: 'product_click', label: 'properties.label', extra: 'null' },
  outbound: { event: 'outbound_click', label: 'properties.host', extra: 'null' },
  conversion: { event: 'form_submit', label: 'properties.form', extra: 'null' },
};

export const DIMENSION_NAMES = Object.keys(DIMENSIONS);

function periodQueries(prefix: string, range: Range): Record<string, string>
{
  const t = within(range);
  return {
    [`${prefix}Totals`]: `select count() as page_views, uniq(distinct_id) as visitors, uniq(properties.session_id) as sessions from events where event = 'page_view' and ${t}`,
    [`${prefix}New`]: `select count() from (select distinct_id, min(timestamp) as first_seen from events where event = 'page_view' group by distinct_id having first_seen >= ${hogTime(range.from)} and first_seen < ${hogTime(range.to)})`,
    [`${prefix}Engagement`]: `select avg(total) from (select properties.session_id as sid, sum(toFloat(properties.duration_ms)) as total from events where event = 'engagement' and ${t} group by sid)`,
  };
}

export function buildQueries(input: ReportInput): Record<string, string>
{
  const { range } = input;
  const t = within(range);

  switch (input.report)
  {
    case 'overview':
    {
      const span = Date.parse(range.to) - Date.parse(range.from);
      const previous: Range = { from: new Date(Date.parse(range.from) - span).toISOString(), to: range.from };
      return {
        ...periodQueries('current', range),
        ...periodQueries('previous', previous),
        active: `select uniq(distinct_id) from events where timestamp >= now() - interval 5 minute and event in (${EVENT_NAMES.map((n) => `'${n}'`).join(', ')}, 'heartbeat')`,
      };
    }
    case 'timeseries':
    {
      const fn = input.bucket === 'hour' ? 'toStartOfHour' : 'toStartOfDay';
      return { series: `select ${fn}(timestamp) as bucket, count() as page_views, uniq(distinct_id) as visitors, uniq(properties.session_id) as sessions from events where event = 'page_view' and ${t} group by bucket order by bucket` };
    }
    case 'top':
    {
      const dim = typeof input.dimension === 'string' ? DIMENSIONS[input.dimension] : undefined;
      if (!dim) throw new Error('Unknown report');
      const limit = clamp(input.limit, 1, 100, 10);
      const landing = dim.landing ? ` and toFloat(properties.is_landing) = 1` : '';
      return { top: `select ${dim.label} as label, count() as views, uniq(distinct_id) as visitors, ${dim.extra} as extra from events where event = '${dim.event}' and ${t}${landing} and ${dim.label} is not null and ${dim.label} != '' group by label order by views desc limit ${limit}` };
    }
    case 'exit':
    {
      const limit = clamp(input.limit, 1, 100, 10);
      return { top: `select exit_path as label, count() as views, uniq(visitor) as visitors, null as extra from (select properties.session_id as sid, argMax(properties.path, timestamp) as exit_path, any(distinct_id) as visitor from events where event = 'page_view' and ${t} group by sid) group by label order by views desc limit ${limit}` };
    }
    case 'sessions':
    {
      const limit = clamp(input.limit, 1, 200, 50);
      const offset = clamp(input.offset, 0, 100000, 0);
      return { sessions: `select properties.session_id as sid, min(timestamp) as started, argMin(properties.path, timestamp) as landing, any(properties.channel) as channel, any(properties.referrer_domain) as referrer, any(properties.$geoip_country_name) as country, any(properties.$geoip_country_code) as code, any(properties.$geoip_city_name) as city, any(properties.device_type) as device, any(properties.browser) as browser, any(properties.os) as os, count() as pages, dateDiff('second', min(timestamp), max(timestamp)) as span_seconds from events where event = 'page_view' and ${t} group by sid order by started desc limit ${limit} offset ${offset}` };
    }
    case 'journey':
    {
      if (typeof input.session !== 'string' || !SESSION_ID.test(input.session)) throw new Error('Invalid session');
      return { journey: `select timestamp, event, properties.path, properties.label, properties.section, properties.host, properties.form from events where properties.session_id = '${input.session}' and event in (${EVENT_NAMES.map((n) => `'${n}'`).join(', ')}) and ${t} order by timestamp asc limit 300` };
    }
    case 'events':
    {
      const limit = clamp(input.limit, 1, 500, 100);
      const offset = clamp(input.offset, 0, 100000, 0);
      const type = typeof input.type === 'string' && (EVENT_NAMES as readonly string[]).includes(input.type) ? input.type : null;
      const filter = type ? `event = '${type}'` : `event in (${EVENT_NAMES.map((n) => `'${n}'`).join(', ')})`;
      return { events: `select timestamp, event, properties.path, properties.$geoip_country_name, properties.$geoip_country_code, properties.$geoip_city_name, properties.device_type, properties.browser, properties.os, left(properties.session_id, 8), properties.label, properties.section, properties.host, properties.form, properties.duration_ms, properties.max_scroll from events where ${filter} and ${t} order by timestamp desc limit ${limit} offset ${offset}` };
    }
    default:
      throw new Error('Unknown report');
  }
}

type Rows = unknown[][];
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0);
const first = (rows: Rows | undefined) => (rows && rows[0]) || [];

function period(prefix: string, results: Record<string, Rows>)
{
  const [pageViews, visitors, sessions] = first(results[`${prefix}Totals`]).map(num);
  const newVisitors = num(first(results[`${prefix}New`])[0]);
  return {
    page_views: pageViews || 0,
    visitors: visitors || 0,
    sessions: sessions || 0,
    new_visitors: newVisitors,
    returning_visitors: Math.max((visitors || 0) - newVisitors, 0),
    avg_engagement_ms: Math.round(num(first(results[`${prefix}Engagement`])[0])),
    pages_per_session: sessions ? Math.round(((pageViews || 0) / sessions) * 100) / 100 : 0,
  };
}

/** Turns raw PostHog rows into the compact objects the dashboard uses. */
export function shapeResult(report: string, results: Record<string, Rows>)
{
  switch (report)
  {
    case 'overview':
      return { current: period('current', results), previous: period('previous', results), active_now: num(first(results.active)[0]) };
    case 'timeseries':
      return (results.series ?? []).map(([bucket, pageViews, visitors, sessions]) => ({ bucket, page_views: num(pageViews), visitors: num(visitors), sessions: num(sessions) }));
    case 'top':
    case 'exit':
      return (results.top ?? []).map(([label, views, visitors, extra]) => ({ label: String(label), views: num(views), visitors: num(visitors), extra: extra === null || extra === undefined ? null : typeof extra === 'string' ? extra : num(extra) }));
    case 'sessions':
      return (results.sessions ?? []).map(([sid, started, landing, channel, referrer, country, code, city, device, browser, os, pages, span]) => ({
        session: String(sid).slice(0, 8), session_full: String(sid), started, landing, channel, referrer, country, code, city, device, browser, os, pages: num(pages), span_seconds: num(span),
      }));
    case 'journey':
      return (results.journey ?? []).map(([timestamp, event, path, label, section, host, form]) => ({ timestamp, event, path, label, section, host, form }));
    case 'events':
      return (results.events ?? []).map(([timestamp, event, path, country, code, city, device, browser, os, session, label, section, host, form, duration, scroll]) => ({
        timestamp, event, path, country, code, city, device, browser, os, session, label, section, host, form,
        duration_ms: duration === null || duration === undefined ? null : num(duration), max_scroll: scroll === null || scroll === undefined ? null : num(scroll),
      }));
    default:
      throw new Error('Unknown report');
  }
}
