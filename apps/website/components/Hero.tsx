'use client';

import { useEffect, useState } from 'react';
import cms from '@/content/site-content.json';
import styles from './Hero.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const capabilities = ['Ocean freight', 'Air cargo', 'Global warehousing', 'Customs & supply chain'];
const slides = cms.hero.slides.filter((slide) => slide.enabled);

const highlightPhrases = [cms.hero.highlight, ...(cms.hero.highlights ?? [])]
  .map((text) => (typeof text === 'string' ? text.trim() : ''))
  .filter((text, index, all) => text.length > 0 && all.indexOf(text) === index);
const phraseCharacters = highlightPhrases.map((text) => Array.from(text));

const longestPhrase = highlightPhrases.reduce((longest, text) => (text.length > longest.length ? text : longest), highlightPhrases[0] ?? '');

function imageUrl(image: string)
{
  if (image.startsWith('/')) return `${basePath}${image}`;
  try
  {
    const url = new URL(image);
    if (url.hostname === 'images.unsplash.com')
    {
      url.searchParams.set('w', '1600');
      url.searchParams.set('q', '72');
      return url.toString();
    }
  } catch
  {                                  }
  return image;
}

const VIDEO_PATTERN = /^(\/|https:\/\/)[^\s"'<>]+\.(mp4|webm)$/i;
const configuredVideo = typeof cms.hero.video === 'string' ? cms.hero.video.trim() : '';
const videoSrc = VIDEO_PATTERN.test(configuredVideo) ? (configuredVideo.startsWith('/') ? `${basePath}${configuredVideo}` : configuredVideo) : '';

const corridors = [
  {
    id: 'sha-rtm',
    code: 'SHA → RTM',
    badge: 'OCEAN',
    routeTag: 'North Europe Direct',
    origin: 'East China / Shanghai Port',
    originCode: 'SHA',
    destination: 'Port of Rotterdam · Europe',
    destCode: 'RTM',
    mode: 'Ocean FCL / LCL',
    status: 'ACTIVE · AIS DISPATCH',
    transit: '24–28 DAYS',
    transitSub: 'Direct Sea Route',
    frequency: '2X / WEEK',
    spaceAlloc: 'TIER-1 ALLOC',
    reliability: '99.4%',
    via: 'Suez Maritime Corridor',
    speed: '18.6 kts',
  },
  {
    id: 'pvg-fra',
    code: 'PVG → FRA',
    badge: 'AIR',
    routeTag: 'Frankfurt Cargo Hub',
    origin: 'Shanghai Pudong Airport',
    originCode: 'PVG',
    destination: 'Frankfurt Hub · Germany',
    destCode: 'FRA',
    mode: 'Priority Air Cargo',
    status: 'SCHEDULED · EXPRESS',
    transit: '48–72 HRS',
    transitSub: 'Express Air Flight',
    frequency: 'DAILY',
    spaceAlloc: 'MAIN-DECK',
    reliability: '99.8%',
    via: 'Direct Sky Cargo Line',
    speed: 'Mach 0.82',
  },
  {
    id: 'ngb-dxb',
    code: 'NGB → DXB',
    badge: 'SEA',
    routeTag: 'Middle East Gateway',
    origin: 'Ningbo-Zhoushan Port',
    originCode: 'NGB',
    destination: 'Jebel Ali · Middle East',
    destCode: 'DXB',
    mode: 'Multimodal Ocean',
    status: 'CLEAR · IN ROTATION',
    transit: '14–16 DAYS',
    transitSub: 'Direct Trade Lane',
    frequency: '3X / WEEK',
    spaceAlloc: 'PRIORITY BERTH',
    reliability: '99.1%',
    via: 'Arabian Gulf Express',
    speed: '19.2 kts',
  },
] as const;

export default function Hero()
{
  const [active, setActive] = useState(0);

  const [warm, setWarm] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [typedLength, setTypedLength] = useState(phraseCharacters[0]?.length ?? 0);
  const [corridorIndex, setCorridorIndex] = useState(0);
  const [corridorPaused, setCorridorPaused] = useState(false);
  const [utcClock, setUtcClock] = useState('');
  const activeCorridor = corridors[corridorIndex];


  useEffect(() =>
  {
    const tick = () =>
    {
      const now = new Date();
      const h = String(now.getUTCHours()).padStart(2, '0');
      const m = String(now.getUTCMinutes()).padStart(2, '0');
      const s = String(now.getUTCSeconds()).padStart(2, '0');
      setUtcClock(`${h}:${m}:${s} UTC`);
    };
    tick();
    const clockTimer = window.setInterval(tick, 1000);
    return () => window.clearInterval(clockTimer);
  }, []);


  useEffect(() =>
  {
    if (corridorPaused || reducedMotion) return;
    const autoTimer = window.setInterval(() =>
    {
      setCorridorIndex((prev) => (prev + 1) % corridors.length);
    }, 5500);
    return () => window.clearInterval(autoTimer);
  }, [corridorPaused, reducedMotion]);

  useEffect(() =>
  {
    const timer = window.setTimeout(() => setWarm(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);



  useEffect(() =>
  {
    const slow = reducedMotion ? 1.8 : 1;
    const TYPE_MS = 75 * slow;
    const HOLD_MS = 2200 * slow;
    const ERASE_MS = 40 * slow;
    const PAUSE_MS = 500 * slow;

    let phrase = 0;
    let current = 0;
    let direction: 1 | -1 = 1;
    let timer: number | undefined;

    const step = () =>
    {
      const length = phraseCharacters[phrase].length;
      if (direction === 1)
      {
        current += 1;
        setTypedLength(current);
        if (current >= length)
        {
          direction = -1;
          timer = window.setTimeout(step, HOLD_MS);
        } else
        {
          timer = window.setTimeout(step, TYPE_MS);
        }
      } else
      {
        current -= 1;
        setTypedLength(current);
        if (current <= 0)
        {
          direction = 1;
          phrase = (phrase + 1) % phraseCharacters.length;
          setPhraseIndex(phrase);
          timer = window.setTimeout(step, PAUSE_MS);
        } else
        {
          timer = window.setTimeout(step, ERASE_MS);
        }
      }
    };

    timer = window.setTimeout(step, 250);
    return () => window.clearTimeout(timer);
  }, [reducedMotion]);

  useEffect(() =>
  {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setReducedMotion(media.matches);
    handleChange();
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() =>
  {
    if (!cms.hero.autoplay || slides.length < 2) return;
    const timer = window.setInterval(() => setActive((current) => (current + 1) % slides.length), Math.max(3000, cms.hero.interval));
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className={styles.hero} id="home" aria-label="SHL International global logistics">
      <div className={styles.slideDeck} aria-hidden="true">
        {videoSrc && !reducedMotion && (
          <video className={styles.video} src={videoSrc} poster={slides[0] ? imageUrl(slides[0].image) : undefined} autoPlay muted loop playsInline preload="metadata" disablePictureInPicture />
        )}
        {slides.map((slide, index) => (
          <div
            key={slide.id}
            className={`${styles.slideLayer} ${index === active % slides.length ? styles.slideActive : ''}`}
            style={{ backgroundImage: index === 0 || warm ? `url("${imageUrl(slide.image)}"), url("${basePath}/hero-bg.webp")` : `url("${basePath}/hero-bg.webp")` }}
          />
        ))}
      </div>
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.grid} aria-hidden="true" />
      <div className={styles.transport} aria-hidden="true">
        <svg className={styles.sea} viewBox="0 0 1200 240" preserveAspectRatio="none" focusable="false">
          <path d="M0 120 Q150 100 300 120 T600 120 T900 120 T1200 120" className={styles.wave} />
          <path d="M0 160 Q150 140 300 160 T600 160 T900 160 T1200 160" className={styles.waveFaint} />
        </svg>
        <svg className={styles.ship} viewBox="0 0 120 50" focusable="false">
          <path d="M8 30 L112 30 L98 46 L22 46 Z" className={styles.hull} />
          <rect x="34" y="16" width="26" height="14" className={styles.cabin} />
          <rect x="66" y="22" width="14" height="8" className={styles.cabin} />
          <rect x="80" y="8" width="3" height="22" className={styles.mast} />
          <path d="M0 48 Q30 42 60 48 T120 48" className={styles.wake} />
        </svg>
        <svg className={styles.plane} viewBox="0 0 160 60" focusable="false">
          <path d="M0 30 L120 30" className={styles.trail} />
          <path d="M118 30 L150 26 L150 34 Z" className={styles.body} />
          <path d="M70 30 L44 6 L36 6 L56 30 Z M70 30 L44 54 L36 54 L56 30 Z" className={styles.wing} />
          <path d="M122 30 L140 18 L144 18 L136 30 Z M122 30 L140 42 L144 42 L136 30 Z" className={styles.tail} />
        </svg>
      </div>
      <div className={styles.shell}>
        <div className={styles.systemBar}>
          <span className={styles.liveDot} aria-hidden="true" />
          <span>SHL INTERNATIONAL</span>
          <span className={styles.systemDivider}>/</span>
          <span>WORLDWIDE LOGISTICS</span>
        </div>
        <div className={styles.layout}>
          <div className={styles.content}>
            <p className={styles.eyebrow}>{cms.hero.eyebrow}</p>
            <h1 className={styles.title} aria-label={`${cms.hero.title} ${cms.hero.highlight}`}>
              {cms.hero.title}
              <span className={styles.titleHighlight} data-text={longestPhrase} aria-hidden="true">
                <span className={styles.typedText}>{(phraseCharacters[phraseIndex] ?? []).slice(0, typedLength).join('')}</span>
              </span>
            </h1>
            <p className={styles.subtitle}>{cms.hero.description}</p>
            <div className={styles.actions}>
              <a href="#quote" className={styles.primaryAction}>{cms.hero.primaryLabel} <span aria-hidden="true">↗</span></a>
              <a href="#services" className={styles.secondaryAction}>{cms.hero.secondaryLabel} <span aria-hidden="true">↓</span></a>
            </div>
            <div className={styles.capabilityStrip} aria-label="Our capabilities">
              {capabilities.map((item) => <span key={item}>{item}</span>)}
            </div>
          </div>

          <aside
            className={styles.console}
            aria-label="SHL Global Corridor Intelligence"
            onMouseEnter={() => setCorridorPaused(true)}
            onMouseLeave={() => setCorridorPaused(false)}
          >
            <div className={styles.consoleHeader}>
              <div>
                <div className={styles.consoleKickerRow}>
                  <span className={styles.consoleKicker}>SHL CORRIDOR INTELLIGENCE</span>
                  <span className={styles.telemetryTag} aria-label="Live Telemetry">
                    <span className={styles.telemetryDot} aria-hidden="true" />
                    {utcClock || 'LIVE AIS'}
                  </span>
                </div>
                <strong className={styles.consoleRouteTitle}>
                  {activeCorridor.code}
                  <span className={styles.routeTagChip}>{activeCorridor.routeTag}</span>
                </strong>
              </div>
              <span className={styles.consoleState}>{activeCorridor.status}</span>
            </div>

            <div className={styles.route}>
              <div className={styles.routePoint}>
                <span className={styles.routeCode}>{activeCorridor.originCode}</span>
                <div>
                  <small>ORIGIN HUB · CHINA</small>
                  <strong>{activeCorridor.origin}</strong>
                </div>
              </div>
              <div className={styles.routeLine} aria-hidden="true">
                <span />
                <div className={styles.routeMidBadge}>
                  <span className={styles.midPulse} />
                  <span className={styles.midVia}>{activeCorridor.via}</span>
                  <span className={styles.midSpeed}>· {activeCorridor.speed}</span>
                </div>
              </div>
              <div className={styles.routePoint}>
                <span className={styles.routeCode}>{activeCorridor.destCode}</span>
                <div>
                  <small>DESTINATION · GLOBAL</small>
                  <strong>{activeCorridor.destination}</strong>
                </div>
              </div>
            </div>

            <div className={styles.corridorTabs} role="tablist" aria-label="Select corridor">
              {corridors.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={corridorIndex === i}
                  className={`${styles.corridorTab} ${corridorIndex === i ? styles.corridorTabActive : ''}`}
                  onClick={() => setCorridorIndex(i)}
                >
                  <span className={styles.tabContent}>
                    <span className={styles.tabCode}>{c.code}</span>
                    <span className={styles.tabBadge}>{c.badge}</span>
                  </span>
                  {corridorIndex === i && (
                    <span
                      key={`progress-${i}`}
                      className={`${styles.corridorProgressBar} ${corridorPaused ? styles.corridorProgressPaused : ''}`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </div>

            <div className={styles.modeGrid}>
              <div className={styles.modeCard}>
                <span>TRANSIT TIME</span>
                <strong className={styles.modeHighlight}>{activeCorridor.transit}</strong>
                <small className={styles.modeSub}>{activeCorridor.transitSub}</small>
              </div>
              <div className={styles.modeCard}>
                <span>DEPARTURES</span>
                <strong>{activeCorridor.frequency}</strong>
                <small className={styles.modeSub}>Scheduled</small>
              </div>
              <div className={styles.modeCard}>
                <span>SPACE ALLOC</span>
                <strong>{activeCorridor.spaceAlloc}</strong>
                <small className={styles.modeSub}>Guaranteed</small>
              </div>
              <div className={styles.modeCard}>
                <span>ON-TIME AIS</span>
                <strong className={styles.modeSuccess}>{activeCorridor.reliability}</strong>
                <small className={styles.modeSub}>Verified</small>
              </div>
            </div>

            <div className={styles.consoleFooter}>
              <span className={styles.consoleAutoCue}>
                <span className={`${styles.autoPulseDot} ${corridorPaused ? styles.autoPulsePaused : ''}`} aria-hidden="true" />
                {corridorPaused ? 'AUTOPLAY PAUSED' : 'AUTO-ROTATING · 5.5s'}
              </span>
              <i aria-hidden="true" />
              <a href="#quote" className={styles.consoleLink}>Check Route ↗</a>
            </div>
          </aside>
        </div>
        {slides.length > 0 && (
          <div className={styles.slideControls}>
            <span className={styles.slideLabel}>{slides[active % slides.length].title}</span>
            <div className={styles.slideIndicators} aria-label="Background photos">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Show image ${index + 1}: ${slide.title}`}
                  aria-pressed={active % slides.length === index}
                  className={`${styles.slideDot} ${active % slides.length === index ? styles.slideDotActive : ''}`}
                  onClick={() => setActive(index)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
