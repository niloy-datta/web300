'use client';

import { useState } from 'react';
import { ANALYTICS_API, eventsToCsv, fetchReport, useReport, type ReportRequest, type EventRow, type JourneyStep, type Overview, type SessionRow, type SeriesPoint, type TopRow } from './api';
import { BarList, Empty, LineChart, Skeleton, WorldBubbles } from './charts';
import { flag, formatDuration, formatNumber, growth, isShortRange, PRESETS, rangeFor, type Preset } from './format';
import styles from './analytics.module.css';

type Props =
{ token: string };

const currentTime = () => Date.now();

type Tab<T extends string> =
{ id: T; label: string };

const GEO: Tab<'country' | 'region' | 'city'>[] = [{ id: 'country', label: 'Countries' }, { id: 'region', label: 'Regions' }, { id: 'city', label: 'Cities' }];
const CONTENT: Tab<string>[] = [
  { id: 'path', label: 'Pages' }, { id: 'landing', label: 'Landing pages' }, { id: 'exit', label: 'Exit pages' }, { id: 'section', label: 'Sections' },
  { id: 'depth', label: 'Scroll depth' }, { id: 'cta', label: 'Buttons & CTAs' }, { id: 'nav', label: 'Menu links' }, { id: 'product', label: 'Services & products' },
  { id: 'outbound', label: 'External links' }, { id: 'conversion', label: 'Enquiries sent' },
];
const SOURCES: Tab<string>[] = [{ id: 'channel', label: 'Channels' }, { id: 'referrer', label: 'Websites' }, { id: 'campaign', label: 'Campaigns' }];
const DEVICES: Tab<string>[] = [{ id: 'device', label: 'Devices' }, { id: 'browser', label: 'Browsers' }, { id: 'os', label: 'Systems' }];
const EVENT_TYPES: Tab<string>[] = [
  { id: '', label: 'All activity' }, { id: 'page_view', label: 'Page views' }, { id: 'section_view', label: 'Sections' }, { id: 'cta_click', label: 'CTAs' },
  { id: 'nav_click', label: 'Menu' }, { id: 'product_click', label: 'Products' }, { id: 'outbound_click', label: 'External' }, { id: 'form_submit', label: 'Enquiries' },
];
const EVENT_NAMES: Record<string, string> = {
  page_view: 'Viewed page', section_view: 'Read section', engagement: 'Time on page', cta_click: 'Clicked button', nav_click: 'Clicked menu link',
  product_click: 'Opened service/product', outbound_click: 'Left to external site', form_submit: 'Sent enquiry',
};

function Tabs<T extends string>({ items, value, onChange, label }:
{ items: Tab<T>[]; value: T; onChange: (id: T) => void; label: string })
{
  return <div className={styles.tabs} role="tablist" aria-label={label}>
    {items.map((item) => <button key={item.id} type="button" role="tab" aria-selected={value === item.id} className={value === item.id ? styles.tabOn : ''} onClick={() => onChange(item.id)}>{item.label}</button>)}
  </div>;
}

function Delta({ current, previous, invert = false }:
{ current: number; previous: number; invert?: boolean })
{
  const change = growth(current, previous);
  if (change === null) return <span className={styles.deltaNone}>No earlier data</span>;
  const good = invert ? change <= 0 : change >= 0;
  return <span className={good ? styles.deltaUp : styles.deltaDown}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% <small>vs previous period</small></span>;
}

function Kpi({ label, value, hint, children }:
{ label: string; value: string; hint: string; children?: React.ReactNode })
{
  return <div className={styles.kpi} title={hint}><small>{label}</small><strong>{value}</strong>{children}</div>;
}

function Card({ title, note, action, children }:
{ title: string; note?: string; action?: React.ReactNode; children: React.ReactNode })
{
  return <section className={styles.card}><header><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</header>{children}</section>;
}

function Status<T>({ report, empty, children }:
{ report:
{ data?: T; error?: string; loading: boolean }; empty: string; children: (data: T) => React.ReactNode })
{
  if (report.loading) return <Skeleton />;
  if (report.error) return <div className={styles.error} role="alert">{report.error}</div>;
  const data = report.data;
  if (data === undefined || (Array.isArray(data) && data.length === 0)) return <Empty>{empty}</Empty>;
  return <>{children(data)}</>;
}

export default function AdminAnalytics({ token }: Props)
{
  const [preset, setPreset] = useState<Preset>('7d');
  const [anchor, setAnchor] = useState(currentTime);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [metric, setMetric] = useState<'page_views' | 'visitors' | 'sessions'>('page_views');
  const [geo, setGeo] = useState<'country' | 'region' | 'city'>('country');
  const [content, setContent] = useState('path');
  const [source, setSource] = useState('channel');
  const [device, setDevice] = useState('device');
  const [eventType, setEventType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const configured = !!ANALYTICS_API;
  const range = rangeFor(preset, anchor, customFrom, customTo);
  const base = configured && range ? { from: range.from, to: range.to } : null;
  const ask = (extra: Record<string, unknown> &
  { report: string }): ReportRequest | null => (base ? { ...base, ...extra } : null);
  const PAGE_SIZE = 50;

  const overview = useReport<Overview>(token, ask({ report: 'overview' }));
  const series = useReport<SeriesPoint[]>(token, ask({ report: 'timeseries', bucket: range && isShortRange(range) ? 'hour' : 'day' }));
  const geoRows = useReport<TopRow[]>(token, ask({ report: 'top', dimension: geo, limit: 15 }));
  const countries = useReport<TopRow[]>(token, ask({ report: 'top', dimension: 'country', limit: 60 }));
  const contentRows = useReport<TopRow[]>(token, ask(content === 'exit' ? { report: 'exit', limit: 15 } : { report: 'top', dimension: content, limit: 15 }));
  const sourceRows = useReport<TopRow[]>(token, ask({ report: 'top', dimension: source, limit: 10 }));
  const deviceRows = useReport<TopRow[]>(token, ask({ report: 'top', dimension: device, limit: 10 }));
  const sessions = useReport<SessionRow[]>(token, ask({ report: 'sessions', limit: 25 }));
  const journey = useReport<JourneyStep[]>(token, journeyId ? (ask({ report: 'journey', session: journeyId })) : null);
  const events = useReport<EventRow[]>(token, ask({ report: 'events', type: eventType || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE }));

  function changePreset(next: Preset)
  { setPreset(next); setAnchor(currentTime()); setPage(0); setJourneyId(null); }

  async function exportCsv()
  {
    if (!base) return;
    setExporting(true); setExportError('');
    try
    {
      const rows = await fetchReport<EventRow[]>(token, { ...base, report: 'events', type: eventType || undefined, limit: 500, offset: 0 });
      const url = URL.createObjectURL(new Blob([eventsToCsv(rows)], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `shl-visitor-activity-${base.from.slice(0, 10)}-to-${base.to.slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause)
    { setExportError(cause instanceof Error ? cause.message : 'The export could not be created.'); }
    finally
    { setExporting(false); }
  }

  if (!configured) return <div className={styles.page}><section className={styles.setup}>
    <h2>Visitor analytics is not connected yet</h2>
    <p>Nothing is shown here until real visits are being collected. No sample numbers are ever displayed.</p>
    <ol>
      <li>Create a free PostHog project and copy its project key.</li>
      <li>Deploy the small reporting service in <code>worker/analytics</code> and keep its private key there.</li>
      <li>Add the project key and the service address to the website settings, then publish the site again.</li>
    </ol>
    <p className={styles.note}>Step-by-step instructions are in <code>docs/ANALYTICS.md</code>.</p>
  </section></div>;

  const current = overview.data?.current;
  const previous = overview.data?.previous;
  const visibleEvents = (events.data ?? []).filter((row) => !search.trim() || JSON.stringify(row).toLowerCase().includes(search.trim().toLowerCase()));

  return <div className={styles.page}>
    <div className={styles.controls}>
      <div className={styles.presets} role="group" aria-label="Date range">
        {PRESETS.map((item) => <button key={item.id} type="button" aria-pressed={preset === item.id} className={preset === item.id ? styles.tabOn : ''} onClick={() => changePreset(item.id)}>{item.label}</button>)}
      </div>
      {preset === 'custom' && <div className={styles.custom}>
        <label>From <input type="date" value={customFrom} max={customTo || undefined} onChange={(event) =>
        { setCustomFrom(event.target.value); setPage(0); }} /></label>
        <label>To <input type="date" value={customTo} min={customFrom || undefined} onChange={(event) =>
        { setCustomTo(event.target.value); setPage(0); }} /></label>
      </div>}
      <button type="button" className={styles.refresh} onClick={() =>
      { setAnchor(currentTime()); }}>Refresh</button>
    </div>
    {!range && <div className={styles.error} role="alert">Choose a start and end date to see the report.</div>}

    <p className={styles.legend}><b>Page views</b> are pages opened · <b>Visitors</b> are different browsers · <b>Sessions</b> are separate visits. Only visitors who accepted analytics are counted, so these numbers are a lower bound of real traffic.</p>

    <div className={styles.kpis}>
      {overview.error ? <div className={styles.error} role="alert">{overview.error}</div> : !current || !previous ? Array.from({ length: 6 }, (_, index) => <Skeleton key={index} height={104} />) : <>
        <Kpi label="Page views" value={formatNumber(current.page_views)} hint="Total pages opened"><Delta current={current.page_views} previous={previous.page_views} /></Kpi>
        <Kpi label="Visitors" value={formatNumber(current.visitors)} hint="Different browsers that visited"><Delta current={current.visitors} previous={previous.visitors} /></Kpi>
        <Kpi label="Sessions" value={formatNumber(current.sessions)} hint="Separate visits"><Delta current={current.sessions} previous={previous.sessions} /></Kpi>
        <Kpi label="New vs returning" value={`${formatNumber(current.new_visitors)} / ${formatNumber(current.returning_visitors)}`} hint="New visitors first seen in this period, and returning visitors seen before"><span className={styles.deltaNone}>new / returning</span></Kpi>
        <Kpi label="Avg. time on site" value={formatDuration(current.avg_engagement_ms)} hint="Active time per session, while the page was open and visible"><Delta current={current.avg_engagement_ms} previous={previous.avg_engagement_ms} /></Kpi>
        <Kpi label="Pages per session" value={String(current.pages_per_session)} hint="Average pages opened in a visit"><Delta current={current.pages_per_session} previous={previous.pages_per_session} /></Kpi>
      </>}
      {overview.data && <div className={styles.live}><i aria-hidden="true" /><strong>{formatNumber(overview.data.active_now)}</strong><span>active in the last 5 minutes</span></div>}
    </div>

    <Card title="Traffic" note="Page views, visitors and sessions over time (project time zone)" action={<Tabs items={[{ id: 'page_views', label: 'Page views' }, { id: 'visitors', label: 'Visitors' }, { id: 'sessions', label: 'Sessions' }]} value={metric} onChange={setMetric} label="Traffic metric" />}>
      <Status report={series} empty="No visits were recorded in this period.">{(points) => <LineChart points={points} metric={metric} hourly={!!range && isShortRange(range)} />}</Status>
    </Card>

    <Card title="Where visitors are" note="Approximate location from the visitor's network. It is never GPS, and some visits have no location." action={<Tabs items={GEO} value={geo} onChange={setGeo} label="Location level" />}>
      <div className={styles.split}>
        <Status report={countries} empty="No location data yet.">{(rows) => <WorldBubbles rows={rows} />}</Status>
        <Status report={geoRows} empty="No location data yet.">{(rows) => <BarList rows={rows} showFlag valueLabel="Page views" />}</Status>
      </div>
    </Card>

    <Card title="Content" note="What visitors read, click and how far they scroll" action={<Tabs items={CONTENT} value={content} onChange={setContent} label="Content report" />}>
      <Status report={contentRows} empty="No activity of this kind in this period.">{(rows) => <BarList rows={rows} valueLabel={content === 'cta' || content === 'nav' || content === 'product' || content === 'outbound' || content === 'conversion' ? 'Clicks' : content === 'depth' ? 'Visits' : 'Views'} extraLabel={content === 'section' ? 'Avg. time' : content === 'depth' ? 'Avg. scroll' : undefined} formatExtra={(value) => content === 'section' ? formatDuration(Number(value)) : `${value}%`} />}</Status>
    </Card>

    <div className={styles.twoCols}>
      <Card title="Traffic sources" note="How people arrived on their first page" action={<Tabs items={SOURCES} value={source} onChange={setSource} label="Source report" />}>
        <Status report={sourceRows} empty="No source data yet.">{(rows) => <BarList rows={rows} valueLabel="Visits" />}</Status>
      </Card>
      <Card title="Devices" note="What visitors use" action={<Tabs items={DEVICES} value={device} onChange={setDevice} label="Device report" />}>
        <Status report={deviceRows} empty="No device data yet.">{(rows) => <BarList rows={rows} valueLabel="Page views" />}</Status>
      </Card>
    </div>

    <Card title="Recent visits" note="Anonymous sessions. Select one to follow the pages and actions in that visit.">
      <Status report={sessions} empty="No visits in this period.">{(rows) => <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>Started</th><th>Landing page</th><th>Source</th><th>Location</th><th>Device</th><th className={styles.num}>Pages</th><th className={styles.num}>Span</th><th>Visit</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.session_full}>
          <td>{new Date(row.started).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</td>
          <td className={styles.mono}>{row.landing}</td>
          <td>{row.referrer ?? row.channel ?? 'Direct'}</td>
          <td>{flag(row.code)} {[row.city, row.country].filter(Boolean).join(', ') || 'Unknown'}</td>
          <td>{[row.device, row.browser, row.os].filter(Boolean).join(' · ') || '—'}</td>
          <td className={styles.num}>{row.pages}</td>
          <td className={styles.num}>{formatDuration(row.span_seconds * 1000)}</td>
          <td><button type="button" className={styles.link} onClick={() => setJourneyId(journeyId === row.session_full ? null : row.session_full)}>{journeyId === row.session_full ? 'Hide' : `#${row.session}`}</button></td>
        </tr>)}</tbody>
      </table></div>}</Status>
      {journeyId && <div className={styles.journey}>
        <h3>Visit journey</h3>
        <Status report={journey} empty="No steps found for this visit.">{(steps) => <ol>{steps.map((step, index) => <li key={`${step.timestamp}-${index}`}>
          <time>{new Date(step.timestamp).toLocaleTimeString('en', { timeStyle: 'medium' })}</time>
          <b>{EVENT_NAMES[step.event] ?? step.event}</b>
          <span className={styles.mono}>{step.label ?? step.section ?? step.host ?? step.form ?? step.path}</span>
        </li>)}</ol>}</Status>
      </div>}
    </Card>

    <Card title="Visitor activity" note="Individual actions, newest first" action={<button type="button" className={styles.refresh} onClick={() => void exportCsv()} disabled={exporting || !range}>{exporting ? 'Preparing…' : 'Export CSV'}</button>}>
      <div className={styles.filters}>
        <Tabs items={EVENT_TYPES} value={eventType} onChange={(id) =>
        { setEventType(id); setPage(0); }} label="Activity type" />
        <input type="search" placeholder="Search this page of results…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search activity" />
      </div>
      {exportError && <div className={styles.error} role="alert">{exportError}</div>}
      <Status report={events} empty="No activity of this kind in this period.">{() => <>
        <div className={styles.scroll}><table className={styles.table}>
          <thead><tr><th>Time</th><th>Action</th><th>Detail</th><th>Page</th><th>Location</th><th>Device</th><th>Visit</th></tr></thead>
          <tbody>{visibleEvents.map((row, index) => <tr key={`${row.timestamp}-${index}`}>
            <td>{new Date(row.timestamp).toLocaleString('en', { dateStyle: 'short', timeStyle: 'medium' })}</td>
            <td>{EVENT_NAMES[row.event] ?? row.event}</td>
            <td>{row.label ?? row.section ?? row.host ?? row.form ?? (row.max_scroll !== null ? `scrolled ${row.max_scroll}%` : '')}{row.duration_ms ? ` · ${formatDuration(row.duration_ms)}` : ''}</td>
            <td className={styles.mono}>{row.path}</td>
            <td>{flag(row.code)} {[row.city, row.country].filter(Boolean).join(', ') || '—'}</td>
            <td>{[row.device, row.browser].filter(Boolean).join(' · ') || '—'}</td>
            <td className={styles.mono}>{row.session ? `#${row.session}` : ''}</td>
          </tr>)}</tbody>
        </table></div>
        {visibleEvents.length === 0 && <Empty>Nothing on this page matches your search.</Empty>}
        <div className={styles.pager}>
          <button type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>← Newer</button>
          <span>Page {page + 1}</span>
          <button type="button" disabled={(events.data?.length ?? 0) < PAGE_SIZE} onClick={() => setPage((value) => value + 1)}>Older →</button>
        </div>
      </>}</Status>
    </Card>
  </div>;
}
