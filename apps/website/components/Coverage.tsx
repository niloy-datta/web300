'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import cms from '@/content/site-content.json';
import RouteMotion from './RouteMotion';
import styles from './Coverage.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const tradeRegions = [
  { id: 'all', label: 'All Global Corridors', tag: '80+ ACTIVE LANES' },
  { id: 'apac', label: 'Asia-Pacific Origin Hubs', tag: 'SHANGHAI HQ · NINGBO · HK' },
  { id: 'europe', label: 'Europe & UK Gateways', tag: 'ROTTERDAM · HAMBURG · FRA' },
  { id: 'mideast', label: 'Middle East & Gulf', tag: 'JEBEL ALI · RIYADH' },
  { id: 'americas', label: 'Americas & Global Ports', tag: 'LAX · JFK · SANTOS' },
] as const;

export default function Coverage()
{
  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [activeMode, setActiveMode] = useState<'all' | 'air' | 'ocean'>('all');
  const [activeHubId, setActiveHubId] = useState<string | null>(null);

  const capabilities = cms.coverage.capabilities;
  const currentRegion = tradeRegions.find((r) => r.id === selectedRegion) ?? tradeRegions[0];

  return (
    <section className={styles.coverage} id="coverage" aria-labelledby="coverage-heading">
      <div className={styles.container}>
        <div className={styles.sectionBadge}>
          <span className={styles.badgeLine} />
          <span className={styles.badgeLabel}>International Coverage</span>
        </div>
        
        <div className={styles.header}>
          <h2 id="coverage-heading" className={`section-heading ${styles.title}`}>{cms.coverage.headline}</h2>
          <p className={styles.subtitle}>{cms.coverage.description}</p>
        </div>

        {/* Region Filter Bar */}
        <div className={styles.regionFilterBar} role="tablist" aria-label="Trade lane regions">
          {tradeRegions.map((region) => (
            <button
              key={region.id}
              type="button"
              role="tab"
              aria-selected={selectedRegion === region.id}
              className={`${styles.regionTab} ${selectedRegion === region.id ? styles.regionTabActive : ''}`}
              onClick={() =>
              {
                setSelectedRegion(region.id);
                setActiveHubId(null);
              }}
            >
              <span className={styles.regionTabLabel}>{region.label}</span>
              <small className={styles.regionTabTag}>{region.tag}</small>
            </button>
          ))}
        </div>

        <div className={styles.mapContainer}>
          <div className={styles.mapHeaderOverlay}>
            <div className={styles.headerLeft}>
              <span className={styles.mapStatusPill}>
                <i className={styles.livePulse} aria-hidden="true" />
                <span className={styles.pillText}>GLOBAL TRADE NETWORK · {currentRegion.tag}</span>
              </span>
            </div>

            {                             }
            <div className={styles.modeSwitcher} role="group" aria-label="Transport corridor mode">
              <button
                type="button"
                className={`${styles.modeBtn} ${activeMode === 'all' ? styles.modeBtnActive : ''}`}
                onClick={() => setActiveMode('all')}
              >
                All Corridors (86)
              </button>
              <button
                type="button"
                className={`${styles.modeBtn} ${activeMode === 'air' ? styles.modeBtnActive : ''}`}
                onClick={() => setActiveMode('air')}
              >
                ✈ Air Express (34)
              </button>
              <button
                type="button"
                className={`${styles.modeBtn} ${activeMode === 'ocean' ? styles.modeBtnActive : ''}`}
                onClick={() => setActiveMode('ocean')}
              >
                🚢 Ocean Freight (52)
              </button>
            </div>
          </div>

          {                               }
          <div className={styles.telemetryTicker} aria-hidden="true">
            <span className={styles.tickerItem}>
              <span className={styles.tickerDot} />
              52 VESSELS AT SEA
            </span>
            <span className={styles.tickerSeparator}>·</span>
            <span className={styles.tickerItem}>
              <span className={styles.tickerDot} />
              34 AIR FREIGHTS IN FLIGHT
            </span>
            <span className={styles.tickerSeparator}>·</span>
            <span className={styles.tickerItem}>
              <span className={styles.tickerDot} />
              99.8% ON-TIME DISPATCH
            </span>
            <span className={styles.tickerSeparator}>·</span>
            <span className={styles.tickerItem}>
              <span className={styles.tickerDot} />
              ALL 16 HUBS ONLINE
            </span>
          </div>

          <div className={styles.mapWrapper}>
            {                              }
            <span className={`${styles.cornerReticle} ${styles.cornerTL}`} aria-hidden="true" />
            <span className={`${styles.cornerReticle} ${styles.cornerTR}`} aria-hidden="true" />
            <span className={`${styles.cornerReticle} ${styles.cornerBL}`} aria-hidden="true" />
            <span className={`${styles.cornerReticle} ${styles.cornerBR}`} aria-hidden="true" />

            <Image
              src={`${basePath}/global-network-map.webp`}
              alt="Illustration of international shipping routes and trade corridors"
              fill
              sizes="(max-width: 768px) 100vw, 1200px"
              style={{ objectFit: 'contain' }}
              className={styles.mapImage}
              priority
            />

            <RouteMotion
              selectedRegion={selectedRegion}
              activeMode={activeMode}
              activeHubId={activeHubId}
              onSelectHub={setActiveHubId}
            />

            <div className={styles.mapCaptionBar} aria-hidden="true">
              <span className={styles.mapCaptionPrompt}>
                Interactive Global Corridors · Hover or tap any hub for live status
              </span>
            </div>
          </div>
        </div>

        <div className={styles.regionsSection}>
          <h3 className={styles.sectionTitle}>How We Support International Shipments</h3>
          <div className={styles.regionsGrid}>
            {capabilities.map(({ id, title, description }) => (
              <article key={id} className={`${styles.regionCard} ${styles.hubCard}`}>
                <div className={styles.regionInfo}>
                  <h4 className={styles.regionName}>{title}</h4>
                  <p className={styles.regionCoverage}>{description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className={styles.cta}>
          <div className={styles.ctaContent}>
            <h3 className={styles.ctaTitle}>Need Route Availability?</h3>
            <p className={styles.ctaText}>Share the origin, destination, and cargo details for a shipment-specific review.</p>
          </div>
          <Link href="/#quote" className={styles.ctaButton}>
            Request a Quote <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
