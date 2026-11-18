import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseUserAgent } from '../lib/analytics/ua.ts';
import { classifyChannel, readUtm, referrerDomain } from '../lib/analytics/channel.ts';
import { privacySignalActive, readConsent, shouldAskConsent, trackingAllowed, writeConsent } from '../lib/analytics/consent.ts';
import { buildBatchBody, buildEvent, classifyClick, cleanProps, outboundHost, pathOnly, scrollDepth } from '../lib/analytics/payload.ts';
import { allowedOrigin, parseRange, RateLimiter } from '../worker/analytics/http.ts';
import { buildQueries, hogTime, shapeResult, DIMENSION_NAMES } from '../worker/analytics/queries.ts';

const range = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T00:00:00.000Z' };
const identity = { visitorId: 'a1b2c3d4-e5f6', sessionId: 's1b2c3d4-e5f6' };



test('nothing is tracked without explicit consent or when a privacy signal is on', () =>
{
  assert.equal(trackingAllowed('unset', false), false);
  assert.equal(trackingAllowed('denied', false), false);
  assert.equal(trackingAllowed('granted', true), false);
  assert.equal(trackingAllowed('granted', false), true);
  assert.equal(privacySignalActive({ globalPrivacyControl: true }), true);
  assert.equal(privacySignalActive({ doNotTrack: '1' }), true);
  assert.equal(privacySignalActive({ doNotTrack: '0' }), false);
});

test('the consent notice only appears when it can change something', () =>
{
  assert.equal(shouldAskConsent('unset', false, true), true);
  assert.equal(shouldAskConsent('unset', true, true), false, 'a privacy signal already decided');
  assert.equal(shouldAskConsent('granted', false, true), false);
  assert.equal(shouldAskConsent('unset', false, false), false, 'analytics is not configured');
});

test('consent is stored and read back safely', () =>
{
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(readConsent(storage), 'unset');
  writeConsent(storage, 'granted');
  assert.equal(readConsent(storage), 'granted');
  store.set('shl-analytics-consent', 'garbage');
  assert.equal(readConsent(storage), 'unset');
  assert.equal(readConsent(undefined), 'unset');
});



test('traffic sources are classified', () =>
{
  assert.equal(referrerDomain('https://www.google.com/search?q=x', 'example.com'), 'google.com');
  assert.equal(referrerDomain('https://example.com/a', 'example.com'), null, 'internal navigation is not a referral');
  assert.equal(referrerDomain('', 'example.com'), null);
  assert.equal(classifyChannel(null, {}), 'direct');
  assert.equal(classifyChannel('google.com', {}), 'search');
  assert.equal(classifyChannel('linkedin.com', {}), 'social');
  assert.equal(classifyChannel('partner-blog.com', {}), 'referral');
  assert.equal(classifyChannel('google.com', { campaign: 'spring' }), 'campaign');
  assert.deepEqual(readUtm('?utm_source=news&utm_medium=email&utm_campaign=spring&x=1'), { source: 'news', medium: 'email', campaign: 'spring' });
});

test('devices, browsers and bots are recognised', () =>
{
  assert.equal(parseUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)').bot, true);
  assert.equal(parseUserAgent('').bot, true);
  const phone = parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1');
  assert.deepEqual([phone.bot, phone.device, phone.os, phone.browser], [false, 'mobile', 'iOS', 'Safari']);
  const desktop = parseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0');
  assert.deepEqual([desktop.bot, desktop.device, desktop.os, desktop.browser], [false, 'desktop', 'Windows', 'Edge']);
});

test('clicks map to the right events and never keep phone numbers or emails', () =>
{
  const base = { sectionId: null, ownHost: 'shl.example', inNav: false };
  assert.deepEqual(classifyClick({ ...base, href: 'tel:+8613800000000', text: 'Call us' }), { event: 'cta_click', props: { label: 'Call us', target: 'tel' } });
  assert.deepEqual(classifyClick({ ...base, href: 'mailto:a@b.com', text: 'Email' }), { event: 'cta_click', props: { label: 'Email', target: 'mailto' } });
  assert.equal(classifyClick({ ...base, href: 'https://www.linkedin.com/company/x', text: 'LinkedIn' }).event, 'outbound_click');
  assert.equal(classifyClick({ ...base, href: 'https://www.linkedin.com/company/x', text: 'LinkedIn' }).props.host, 'linkedin.com');
  assert.equal(classifyClick({ ...base, inNav: true, href: '/services/', text: 'Services' }).event, 'nav_click');
  assert.equal(classifyClick({ ...base, href: '/#quote', text: 'Request a Quote' }).event, 'cta_click');
  assert.equal(classifyClick({ ...base, href: null, sectionId: 'trading-products', text: 'Steel' }).event, 'product_click');
  assert.equal(classifyClick({ ...base, href: '/about/', text: 'Read more' }), null);
});



test('only the page path is recorded, never the query string', () =>
{
  assert.equal(pathOnly('/services/?email=a@b.com#top'), '/services/');
  assert.equal(outboundHost('mailto:a@b.com', 'x.com'), null);
  assert.equal(scrollDepth(0, 800, 4000), 20);
  assert.equal(scrollDepth(5000, 800, 4000), 100);
  assert.equal(scrollDepth(0, 800, 0), 0);
});

test('properties are whitelisted and sanitised', () =>
{
  const props = cleanProps({ path: '/a', label: '  Quote\n ', email: 'a@b.com', password: 'x', duration_ms: 1234.6, empty: '', missing: undefined });
  assert.deepEqual(props, { path: '/a', label: 'Quote', duration_ms: 1235 });
});

test('the batch sent to PostHog contains anonymous ids and no person profile', () =>
{
  const body = JSON.parse(buildBatchBody('phc_key', identity, [buildEvent('page_view', { path: '/team/' }, new Date('2026-01-01T00:00:00Z'))]));
  assert.equal(body.api_key, 'phc_key');
  assert.equal(body.batch[0].event, 'page_view');
  assert.equal(body.batch[0].properties.distinct_id, identity.visitorId);
  assert.equal(body.batch[0].properties.$process_person_profile, false);
  assert.equal(JSON.stringify(body).includes('@'), false);
  assert.equal(buildBatchBody('', identity, [buildEvent('page_view', {})]), null, 'no key, no tracking');
  assert.equal(buildBatchBody('k', { visitorId: 'x', sessionId: 'y' }, [buildEvent('page_view', {})]), null);
});



test('only allow-listed websites may call the reporting Worker', () =>
{
  const list = 'https://niloy-datta.github.io, http://localhost:3000/';
  assert.equal(allowedOrigin('https://niloy-datta.github.io', list), 'https://niloy-datta.github.io');
  assert.equal(allowedOrigin('https://evil.example', list), null);
  assert.equal(allowedOrigin(null, list), null);
});

test('date ranges are validated and capped', () =>
{
  assert.ok(parseRange('2026-01-01', '2026-01-31'));
  assert.equal(parseRange('2026-02-01', '2026-01-01'), null);
  assert.equal(parseRange('nope', '2026-01-01'), null);
  assert.equal(parseRange('2020-01-01', '2026-01-01'), null);
});

test('the rate limiter blocks bursts and recovers', () =>
{
  const limiter = new RateLimiter(3, 1000);
  assert.equal(limiter.allow('a', 3, 0), true);
  assert.equal(limiter.allow('a', 1, 5), false);
  assert.equal(limiter.allow('b', 1, 5), true);
  assert.equal(limiter.allow('a', 1, 2000), true);
});

test('queries only use validated values', () =>
{
  assert.equal(hogTime(range.from), "toDateTime('2026-01-01 00:00:00')");
  assert.throws(() => hogTime('not a date'));
  assert.throws(() => buildQueries({ report: 'top', range, dimension: "path'; drop table events;--" }));
  assert.throws(() => buildQueries({ report: 'journey', range, session: "x' or '1'='1" }));
  assert.throws(() => buildQueries({ report: 'nonsense', range }));
  const events = buildQueries({ report: 'events', range, type: "page_view' or 1=1 --", limit: 'abc', offset: -9 });
  assert.match(events.events, /event in \(/, 'an unknown event type falls back to the safe default list');
  assert.doesNotMatch(events.events, /1=1/);
  assert.match(events.events, /limit 100 offset 0/);
});

test('every dimension builds a query and numbers are clamped', () =>
{
  for (const dimension of DIMENSION_NAMES) assert.match(buildQueries({ report: 'top', range, dimension, limit: 9999 }).top, /limit 100$/);
  assert.match(buildQueries({ report: 'top', range, dimension: 'channel' }).top, /is_landing/, 'sources use landing views only');
  assert.match(buildQueries({ report: 'exit', range }).top, /argMax/);
});

test('overview compares against the previous period of equal length', () =>
{
  const queries = buildQueries({ report: 'overview', range });
  assert.match(queries.previousTotals, /2025-12-02 00:00:00/);
  assert.ok(queries.active.includes('5 minute'));
});

test('results are shaped without inventing numbers', () =>
{
  const overview = shapeResult('overview', {
    currentTotals: [[100, 40, 55]], currentNew: [[10]], currentEngagement: [[61234.4]],
    previousTotals: [[50, 20, 25]], previousNew: [[5]], previousEngagement: [[null]], active: [[3]],
  });
  assert.deepEqual(overview.current, { page_views: 100, visitors: 40, sessions: 55, new_visitors: 10, returning_visitors: 30, avg_engagement_ms: 61234, pages_per_session: 1.82 });
  assert.equal(overview.previous.avg_engagement_ms, 0);
  assert.equal(overview.active_now, 3);
  const empty = shapeResult('overview', {});
  assert.equal(empty.current.page_views, 0);
  assert.equal(empty.current.pages_per_session, 0);
  assert.deepEqual(shapeResult('top', { top: [['United Kingdom', 5, 3, 'GB'], ['/a', '2', 1, null]] }), [
    { label: 'United Kingdom', views: 5, visitors: 3, extra: 'GB' }, { label: '/a', views: 2, visitors: 1, extra: null },
  ]);
});

test('the Worker checks repository write access and never stores or logs data', () =>
{
  const worker = readFileSync(new URL('../worker/analytics/index.ts', import.meta.url), 'utf8');
  assert.match(worker, /permissions\?\.push !== true/);
  assert.match(worker, /allowedOrigin/);
  assert.doesNotMatch(worker, /console\.log/);
});

test('the website never contains the private PostHog key', () =>
{
  for (const file of ['../lib/analytics/tracker.ts', '../components/AnalyticsTracker.tsx', '../app/admin/analytics/api.ts'])
  {
    let source = '';
    try
    { source = readFileSync(new URL(file, import.meta.url), 'utf8'); } catch
    { continue; }
    assert.doesNotMatch(source, /PERSONAL_API_KEY|phx_/);
  }
});
