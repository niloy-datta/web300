'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, FocusEvent, PointerEvent } from 'react';
import Link from 'next/link';
import styles from './ShipmentJourney.module.css';
import cms from '@/content/site-content.json';

const stageDeliverables: Record<string, string[]> = {
  SOURCE: [
    'Direct factory negotiation and verified supplier discovery in industrial clusters',
    'Commercial contract review, pro-forma invoice checking, and procurement terms',
    'Production milestone alignment and export license validation',
  ],
  VERIFY: [
    'On-site factory quality control (QC) and pre-shipment cargo verification',
    'Packaging durability, barcode labeling, and drop-test validation',
    'Defect prevention and detailed pre-shipment verification reporting',
  ],
  STAGE: [
    'Staging across CFS consolidation warehouses in Shanghai, Ningbo, and Shenzhen',
    'Multi-vendor order consolidation, palletization, and export packing',
    'Cargo weight/cube measurement and staging inventory safety',
  ],
  LOAD: [
    'Container stuffing supervision and multimodal space booking',
    'Verified Gross Mass (VGM) certification and international seal verification',
    'Export customs manifest generation and terminal gate-in coordination',
  ],
  MOVE: [
    'Direct maritime vessel or priority air freight space allocation',
    'Active transit coordination across 80+ global trade lanes',
    'Transshipment milestone tracking and multimodal feeder sync',
  ],
  CLEAR: [
    'Import/export customs clearance, HS code classification and compliance review',
    'Tariff, duty, and documentation submission to port authorities',
    'Terminal release monitoring and demurrage prevention',
  ],
  HANDOFF: [
    'Final-mile destination transport and regional distribution logistics',
    'Consignee delivery appointment coordination and proof of delivery (POD)',
    'End-to-end performance confirmation and post-delivery review',
  ],
};


const CHECKPOINTS = [
  { x: 50, y: 84, label: 'Factory', sub: 'Origin' },
  { x: 175, y: 58, label: 'CFS Hub', sub: 'Consolidation' },
  { x: 300, y: 74, label: 'Export Port', sub: 'Clearance' },
  { x: 425, y: 100, label: 'Transit', sub: 'International' },
  { x: 550, y: 84, label: 'Delivery', sub: 'Destination' },
] as const;



const STAGE_POSITION: Record<string, number> = { SOURCE: 0, VERIFY: 0.35, STAGE: 1, LOAD: 2, MOVE: 3, CLEAR: 3.65, HANDOFF: 4 };


const ROUTE_PATH = CHECKPOINTS.reduce((d, point, i, all) =>
{
  if (i === 0) return `M${point.x} ${point.y}`;
  const p0 = all[Math.max(0, i - 2)];
  const p1 = all[i - 1];
  const p3 = all[Math.min(all.length - 1, i + 1)];
  const c1 = { x: p1.x + (point.x - p0.x) / 6, y: p1.y + (point.y - p0.y) / 6 };
  const c2 = { x: point.x - (p3.x - p1.x) / 6, y: point.y - (p3.y - p1.y) / 6 };
  return `${d} C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${point.x} ${point.y}`;
}, '');

const STAGE_MS = 5500;
const TRAVEL_MS = 950;

const subscribeMotion = (notify: () => void) =>
{
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function ShipmentJourney()
{
  const steps = cms.journey.steps;
  const [activeStage, setActiveStage] = useState(0);
  const [autoplay, setAutoplay] = useState(true);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion, () => true);

  const stageRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<SVGPathElement>(null);
  const progressRef = useRef<SVGPathElement>(null);
  const markerRef = useRef<SVGGElement>(null);
  const fractionRef = useRef(0);
  const nodeFractionsRef = useRef<number[] | null>(null);

  const current = steps[activeStage] ?? steps[0];
  const deliverables = stageDeliverables[current.title] ?? [
    'Dedicated logistics management and milestone tracking',
    'Direct communication with local and international handlers',
  ];
  const position = STAGE_POSITION[current.title] ?? (activeStage / Math.max(1, steps.length - 1)) * (CHECKPOINTS.length - 1);
  const touring = autoplay && !reducedMotion;
  const tourRunning = touring && inView && !hovered && !focused;


  useEffect(() =>
  {
    const element = stageRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);


  useEffect(() =>
  {
    const track = trackRef.current;
    const progress = progressRef.current;
    const marker = markerRef.current;
    if (!track || !progress || !marker) return;

    const total = track.getTotalLength();
    if (!nodeFractionsRef.current)
    {

      const SAMPLES = 240;
      nodeFractionsRef.current = CHECKPOINTS.map((point) =>
      {
        let best = 0;
        let bestDistance = Infinity;
        for (let k = 0; k <= SAMPLES; k += 1)
        {
          const p = track.getPointAtLength((k / SAMPLES) * total);
          const distance = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
          if (distance < bestDistance)
          { bestDistance = distance; best = k / SAMPLES; }
        }
        return best;
      });
    }
    const nodes = nodeFractionsRef.current;
    const lower = Math.floor(position);
    const upper = Math.min(nodes.length - 1, lower + 1);
    const target = nodes[lower] + (nodes[upper] - nodes[lower]) * (position - lower);

    const draw = (fraction: number) =>
    {
      const point = track.getPointAtLength(fraction * total);
      marker.setAttribute('transform', `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`);
      progress.style.strokeDashoffset = String(1 - fraction);
      fractionRef.current = fraction;
    };

    if (reducedMotion)
    {
      draw(target);
      return;
    }

    const from = fractionRef.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) =>
    {
      const t = Math.min(1, (now - start) / TRAVEL_MS);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      draw(from + (target - from) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [position, reducedMotion]);

  // On narrow screens the stage rail scrolls sideways; keep the toured stage in view without moving the page.
  useEffect(() =>
  {
    const rail = railRef.current;
    if (!touring || !rail || rail.scrollWidth <= rail.clientWidth) return;
    const step = rail.querySelectorAll<HTMLElement>('article')[activeStage];
    if (step) rail.scrollTo({ left: step.offsetLeft - (rail.clientWidth - step.offsetWidth) / 2, behavior: 'smooth' });
  }, [activeStage, touring]);

  const nextStage = () => setActiveStage((stage) => (stage + 1) % steps.length);
  const chooseStage = (index: number) =>
  {
    setActiveStage(index);
    setAutoplay(false);
  };
  const handlePointerEnter = (event: PointerEvent) =>
  { if (event.pointerType === 'mouse') setHovered(true); };
  const handleBlur = (event: FocusEvent<HTMLDivElement>) =>
  {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
  };

  return (
    <section className={styles.section} id="process" aria-labelledby="journey-heading">
      <div className={styles.shell}>
        <div className={styles.intro}>
          <p className={`section-eyebrow ${styles.eyebrow}`}>{cms.journey.eyebrow}</p>
          <h2 id="journey-heading" className="section-heading">{cms.journey.headline}</h2>
          <p>{cms.journey.description}</p>
        </div>

        <div
          ref={stageRef}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={handleBlur}
        >
          <div ref={railRef} className={styles.rail} aria-label="Shipment coordination journey" role="tablist">
            <div className={styles.progress} aria-hidden="true"><span /></div>
            {steps.map((step, index) =>
            {
              const isActive = activeStage === index;
              return (
                <article
                  className={`${styles.step} ${isActive ? styles.stepActive : ''}`}
                  key={`${step.title}-${index}`}
                  style={{ '--step': index } as CSSProperties}
                >
                  <button
                    type="button"
                    className={styles.stepButton}
                    onClick={() => chooseStage(index)}
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Stage ${index + 1}: ${step.title} - ${step.description}`}
                  >
                    <span className={styles.number}>{String(index + 1).padStart(2, '0')}</span>
                    <span className={styles.node} aria-hidden="true" />
                    <div>
                      <h3>{step.title}</h3>
                      <p>{step.description}</p>
                    </div>
                  </button>
                </article>
              );
            })}
          </div>

          {                                                                              }
          <div className={styles.spotlight} aria-live={touring ? 'off' : 'polite'}>
            <div className={styles.spotlightHeader}>
              <span key={activeStage} className={styles.spotlightBadge}>
                {`STAGE ${String(activeStage + 1).padStart(2, '0')} // ${current.title} COORDINATION`}
              </span>
              <div className={styles.headerTools}>
                <span className={styles.spotlightDisclaimer}>
                  ILLUSTRATIVE SHIPMENT STAGE · SPECIALIST COORDINATED
                </span>
                {!reducedMotion && (
                  <button
                    type="button"
                    className={styles.tourToggle}
                    onClick={() => setAutoplay((value) => !value)}
                    aria-pressed={autoplay}
                    aria-label={autoplay ? 'Pause the stage tour' : 'Play the stage tour'}
                  >
                    <span aria-hidden="true">{autoplay ? '❚❚' : '▶'}</span>
                    {autoplay ? 'Pause tour' : 'Play tour'}
                  </button>
                )}
              </div>
              {touring && (
                <span
                  key={`timer-${activeStage}`}
                  className={styles.tourTimer}
                  style={{ animationDuration: `${STAGE_MS}ms`, animationPlayState: tourRunning ? 'running' : 'paused' }}
                  onAnimationEnd={nextStage}
                  aria-hidden="true"
                />
              )}
            </div>

            <div className={styles.spotlightGrid}>
              <div className={styles.spotlightRoute}>
                <svg viewBox="0 0 600 160" className={styles.spotlightSvg} aria-hidden="true" focusable="false">
                  <defs>
                    <linearGradient id="journey-track-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#55e6ff" />
                      <stop offset="50%" stopColor="#e8c35a" />
                      <stop offset="100%" stopColor="#55e6ff" />
                    </linearGradient>
                  </defs>

                  {                                                                                   }
                  <path ref={trackRef} d={ROUTE_PATH} className={styles.track} />
                  <path
                    ref={progressRef}
                    d={ROUTE_PATH}
                    pathLength={1}
                    className={styles.trackProgress}
                    stroke="url(#journey-track-grad)"
                    style={{ strokeDashoffset: 1 }}
                  />

                  {CHECKPOINTS.map((point, index) =>
                  {
                    const reached = index <= position + 0.001;
                    const isCurrent = index === Math.round(position);
                    return (
                      <g
                        key={point.label}
                        className={`${styles.checkpoint} ${reached ? styles.checkpointReached : ''} ${isCurrent ? styles.checkpointCurrent : ''}`}
                      >
                        {isCurrent && <circle cx={point.x} cy={point.y} r="9" className={styles.checkpointPulse} />}
                        <circle cx={point.x} cy={point.y} r={isCurrent ? 7 : 5} className={styles.checkpointDot} />
                        <text x={point.x} y={point.y - 18} textAnchor="middle" className={styles.checkpointLabel}>{point.label}</text>
                        <text x={point.x} y={point.y + 26} textAnchor="middle" className={styles.checkpointSub}>{point.sub}</text>
                      </g>
                    );
                  })}

                  {                                                             }
                  <g ref={markerRef} transform={`translate(${CHECKPOINTS[0].x} ${CHECKPOINTS[0].y})`}>
                    <circle r="15" className={styles.markerHalo} />
                    <circle r="5.5" className={styles.markerCore} />
                  </g>
                </svg>
              </div>

              <div key={activeStage} className={styles.spotlightDetails}>
                <h4>{current.title}: {current.description}</h4>
                <p>
                  During this phase, SHL specialists oversee operational execution, ensuring cargo specifications, compliance benchmarks, and schedules align seamlessly.
                </p>
                <ul className={styles.spotlightDeliverables}>
                  {deliverables.map((item, index) => (
                    <li key={item} style={{ '--i': index } as CSSProperties}>
                      <i aria-hidden="true">✓</i>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/#quote" className={styles.spotlightAction}>
                  <span>Plan Stage with SHL</span>
                  <span aria-hidden="true">↗</span>
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.statement}>
          <span>{cms.journey.statementTop}</span>
          <strong>{cms.journey.statementBottom}</strong>
          <Link href="/#quote">{cms.journey.actionLabel} <span aria-hidden="true">↗</span></Link>
        </div>
      </div>
    </section>
  );
}
