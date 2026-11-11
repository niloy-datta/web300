'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import styles from './RouteMotion.module.css';

export interface LogisticsHub
{
  id: string;
  name: string;
  code: string;
  region: 'apac' | 'europe' | 'mideast' | 'americas';
  x: number;
  y: number;
  role: string;
  status: 'active' | 'priority' | 'hub';
  activeRoutes: number;
  connections: string[];
  isHQ?: boolean;
}

export const HUBS: Record<string, LogisticsHub> = {
  shanghai: {
    id: 'shanghai',
    name: 'Shanghai Global HQ',
    code: 'SHA / PVG',
    region: 'apac',
    x: 808,
    y: 410,
    role: 'Global Command HQ & Deepwater Port Terminal',
    status: 'priority',
    activeRoutes: 36,
    connections: ['Rotterdam', 'Los Angeles', 'Dubai', 'Singapore', 'New York', 'Tokyo'],
    isHQ: true,
  },
  ningbo: {
    id: 'ningbo',
    name: 'Ningbo-Zhoushan',
    code: 'NGB',
    region: 'apac',
    x: 818,
    y: 432,
    role: 'Container Mega-Port & Heavy Cargo Hub',
    status: 'active',
    activeRoutes: 24,
    connections: ['Rotterdam', 'Los Angeles', 'Dubai'],
  },
  hongkong: {
    id: 'hongkong',
    name: 'Hong Kong & Shenzhen',
    code: 'HKG / SZX',
    region: 'apac',
    x: 792,
    y: 456,
    role: 'Air Cargo Super-Hub & Greater Bay Gateway',
    status: 'active',
    activeRoutes: 30,
    connections: ['London', 'Frankfurt', 'New York', 'Singapore', 'Dubai'],
  },
  tokyo: {
    id: 'tokyo',
    name: 'Tokyo & Yokohama',
    code: 'TYO / HND',
    region: 'apac',
    x: 864,
    y: 416,
    role: 'North Pacific Air & High-Tech Gateway',
    status: 'active',
    activeRoutes: 22,
    connections: ['Los Angeles', 'Shanghai', 'Singapore'],
  },
  singapore: {
    id: 'singapore',
    name: 'Singapore Mega-Hub',
    code: 'SIN / PSA',
    region: 'apac',
    x: 763,
    y: 490,
    role: 'Primary Transshipment Hub & Maritime Chokepoint',
    status: 'priority',
    activeRoutes: 42,
    connections: ['Shanghai', 'Dubai', 'Rotterdam', 'Sydney', 'Mumbai'],
  },
  sydney: {
    id: 'sydney',
    name: 'Sydney Gateway',
    code: 'SYD',
    region: 'apac',
    x: 858,
    y: 610,
    role: 'Oceania Strategic Maritime & Air Terminal',
    status: 'active',
    activeRoutes: 18,
    connections: ['Singapore', 'Shanghai', 'Los Angeles'],
  },
  mumbai: {
    id: 'mumbai',
    name: 'Mumbai / JNPT',
    code: 'BOM / JNPT',
    region: 'mideast',
    x: 695,
    y: 439,
    role: 'South Asian Industrial Corridor & Marine Port',
    status: 'active',
    activeRoutes: 20,
    connections: ['Dubai', 'Singapore', 'Shanghai'],
  },
  dubai: {
    id: 'dubai',
    name: 'Dubai / Jebel Ali',
    code: 'DXB / JEA',
    region: 'mideast',
    x: 614,
    y: 438,
    role: 'Middle East Sea-Air Cross-Continental Gateway',
    status: 'priority',
    activeRoutes: 34,
    connections: ['Shanghai', 'Rotterdam', 'Singapore', 'London', 'New York'],
  },
  riyadh: {
    id: 'riyadh',
    name: 'Riyadh Logistics City',
    code: 'RUH',
    region: 'mideast',
    x: 598,
    y: 450,
    role: 'Gulf Inland Distribution Hub & Air Cargo Port',
    status: 'active',
    activeRoutes: 16,
    connections: ['Dubai', 'Rotterdam', 'Singapore'],
  },
  rotterdam: {
    id: 'rotterdam',
    name: 'Rotterdam Gateway',
    code: 'RTM',
    region: 'europe',
    x: 495,
    y: 358,
    role: 'Primary European Maritime Terminal & Automated Port',
    status: 'priority',
    activeRoutes: 38,
    connections: ['Shanghai', 'New York', 'Dubai', 'Santos', 'Singapore'],
  },
  frankfurt: {
    id: 'frankfurt',
    name: 'Frankfurt & Hamburg',
    code: 'FRA / HAM',
    region: 'europe',
    x: 512,
    y: 352,
    role: 'Central European Airfreight & Intermodal Hub',
    status: 'active',
    activeRoutes: 28,
    connections: ['Shanghai', 'Hong Kong', 'New York', 'Dubai'],
  },
  london: {
    id: 'london',
    name: 'London Gateway',
    code: 'LHR / LGW',
    region: 'europe',
    x: 474,
    y: 348,
    role: 'UK Strategic Air & Multimodal Gateway',
    status: 'active',
    activeRoutes: 26,
    connections: ['Hong Kong', 'New York', 'Dubai', 'Rotterdam'],
  },
  newyork: {
    id: 'newyork',
    name: 'New York & New Jersey',
    code: 'JFK / EWR',
    region: 'americas',
    x: 272,
    y: 388,
    role: 'Atlantic Multimodal Gateway & Express Terminal',
    status: 'priority',
    activeRoutes: 34,
    connections: ['Rotterdam', 'Shanghai', 'London', 'Santos', 'Los Angeles'],
  },
  losangeles: {
    id: 'losangeles',
    name: 'Los Angeles & Long Beach',
    code: 'LAX / LGB',
    region: 'americas',
    x: 156,
    y: 418,
    role: 'Pacific Ocean Gateway & Trans-Pacific Express',
    status: 'priority',
    activeRoutes: 32,
    connections: ['Shanghai', 'Tokyo', 'New York', 'Sydney'],
  },
  santos: {
    id: 'santos',
    name: 'Santos / São Paulo',
    code: 'SSZ / GRU',
    region: 'americas',
    x: 325,
    y: 642,
    role: 'Latin America Sea Gateway & Intermodal Terminal',
    status: 'active',
    activeRoutes: 18,
    connections: ['New York', 'Rotterdam', 'Shanghai'],
  },
  capetown: {
    id: 'capetown',
    name: 'Cape Town & Durban',
    code: 'CPT / DUR',
    region: 'europe',
    x: 535,
    y: 625,
    role: 'South African Maritime Gateway',
    status: 'active',
    activeRoutes: 14,
    connections: ['Rotterdam', 'Dubai', 'Singapore'],
  },
};

interface RouteConfig
{
  id: string;
  from: string;
  to: string;
  lift: number;
  mode: 'air' | 'ocean';
  duration: number;
  delay: number;
  regions: ('all' | 'apac' | 'europe' | 'mideast' | 'americas')[];
}

const ROUTES: RouteConfig[] = [

  { id: 'sh-sin', from: 'shanghai', to: 'singapore', lift: 28, mode: 'ocean', duration: 4.8, delay: 0.2, regions: ['all', 'apac'] },
  { id: 'sin-dxb', from: 'singapore', to: 'dubai', lift: 45, mode: 'ocean', duration: 5.6, delay: 1.1, regions: ['all', 'apac', 'mideast'] },
  { id: 'dxb-rtm', from: 'dubai', to: 'rotterdam', lift: 48, mode: 'ocean', duration: 6.0, delay: 2.3, regions: ['all', 'mideast', 'europe'] },
  { id: 'rtm-nyc', from: 'rotterdam', to: 'newyork', lift: 62, mode: 'ocean', duration: 6.4, delay: 0.8, regions: ['all', 'europe', 'americas'] },
  { id: 'nyc-ssz', from: 'newyork', to: 'santos', lift: -45, mode: 'ocean', duration: 6.8, delay: 2.8, regions: ['all', 'americas'] },
  { id: 'rtm-ssz', from: 'rotterdam', to: 'santos', lift: 40, mode: 'ocean', duration: 7.2, delay: 1.8, regions: ['all', 'europe', 'americas'] },
  { id: 'sin-syd', from: 'singapore', to: 'sydney', lift: -30, mode: 'ocean', duration: 5.4, delay: 3.2, regions: ['all', 'apac'] },
  { id: 'sh-syd', from: 'shanghai', to: 'sydney', lift: -45, mode: 'ocean', duration: 6.5, delay: 0.5, regions: ['all', 'apac'] },
  { id: 'dxb-bom', from: 'dubai', to: 'mumbai', lift: 20, mode: 'ocean', duration: 4.2, delay: 1.5, regions: ['all', 'mideast'] },
  { id: 'bom-sin', from: 'mumbai', to: 'singapore', lift: 25, mode: 'ocean', duration: 4.6, delay: 2.9, regions: ['all', 'mideast', 'apac'] },
  { id: 'rtm-cpt', from: 'rotterdam', to: 'capetown', lift: 48, mode: 'ocean', duration: 7.0, delay: 3.5, regions: ['all', 'europe'] },


  { id: 'sh-fra', from: 'shanghai', to: 'frankfurt', lift: 110, mode: 'air', duration: 5.0, delay: 0.4, regions: ['all', 'apac', 'europe'] },
  { id: 'hkg-lon', from: 'hongkong', to: 'london', lift: 120, mode: 'air', duration: 5.2, delay: 1.6, regions: ['all', 'apac', 'europe'] },
  { id: 'sh-dxb-air', from: 'shanghai', to: 'dubai', lift: 55, mode: 'air', duration: 4.6, delay: 2.4, regions: ['all', 'apac', 'mideast'] },
  { id: 'dxb-lon', from: 'dubai', to: 'london', lift: 38, mode: 'air', duration: 4.4, delay: 0.9, regions: ['all', 'mideast', 'europe'] },
  { id: 'lon-nyc', from: 'london', to: 'newyork', lift: 75, mode: 'air', duration: 4.8, delay: 2.0, regions: ['all', 'europe', 'americas'] },
  { id: 'nyc-lax', from: 'newyork', to: 'losangeles', lift: 45, mode: 'air', duration: 4.2, delay: 1.2, regions: ['all', 'americas'] },
  { id: 'sh-tyo', from: 'shanghai', to: 'tokyo', lift: -25, mode: 'air', duration: 3.6, delay: 2.7, regions: ['all', 'apac'] },
  { id: 'tyo-lax', from: 'tokyo', to: 'losangeles', lift: 150, mode: 'air', duration: 6.2, delay: 0.7, regions: ['all', 'apac', 'americas'] },
  { id: 'sh-lax-sea', from: 'shanghai', to: 'losangeles', lift: 130, mode: 'ocean', duration: 7.5, delay: 3.8, regions: ['all', 'apac', 'americas'] },
];

const arcPath = (from:
{ x: number; y: number }, to:
{ x: number; y: number }, lift: number) =>
{
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return `M${from.x},${from.y} L${to.x},${to.y}`;
  const normX = -dy / dist;
  const normY = dx / dist;
  const midX = (from.x + to.x) / 2 + normX * lift;
  const midY = (from.y + to.y) / 2 + normY * lift;
  return `M${from.x},${from.y} Q${midX.toFixed(1)},${midY.toFixed(1)} ${to.x},${to.y}`;
};

const subscribe = (notify: () => void) =>
{
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const snapshot = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface RouteMotionProps
{
  selectedRegion?: string;
  activeMode?: 'all' | 'air' | 'ocean';
  activeHubId?: string | null;
  onSelectHub?: (hubId: string | null) => void;
}

export default function RouteMotion({
  selectedRegion = 'all',
  activeMode = 'all',
  activeHubId = null,
  onSelectHub,
}: RouteMotionProps)
{
  const reduced = useSyncExternalStore(subscribe, snapshot, () => true);
  const [hoveredHubId, setHoveredHubId] = useState<string | null>(null);

  const currentActiveHubId = hoveredHubId ?? activeHubId;
  const currentActiveHub = currentActiveHubId ? HUBS[currentActiveHubId] : null;

  const handleHubClick = (id: string) =>
  {
    if (onSelectHub)
    {
      onSelectHub(activeHubId === id ? null : id);
    }
  };

  const isHubHighlighted = (hub: LogisticsHub) =>
  {
    if (currentActiveHubId)
    {
      return (
        hub.id === currentActiveHubId ||
        currentActiveHub?.connections.some((c) => hub.name.toLowerCase().includes(c.toLowerCase()))
      );
    }
    if (selectedRegion === 'all') return true;
    return hub.region === selectedRegion;
  };

  const isRouteVisible = (route: RouteConfig) =>
  {
    if (activeMode !== 'all' && route.mode !== activeMode) return false;
    if (currentActiveHubId)
    {
      return route.from === currentActiveHubId || route.to === currentActiveHubId;
    }
    if (selectedRegion === 'all') return true;
    return route.regions.some((region) => region === selectedRegion);
  };

  return (
    <div className={styles.wrapper}>
      <svg
        className={styles.overlay}
        viewBox="0 0 1024 1024"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {                                               }
          <radialGradient id="air-comet-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="35%" stopColor="#f5d76e" stopOpacity="0.9" />
            <stop offset="70%" stopColor="#d4af37" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#d4af37" stopOpacity="0" />
          </radialGradient>

          {                                                   }
          <radialGradient id="ocean-comet-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e0faff" stopOpacity="1" />
            <stop offset="35%" stopColor="#67d4e2" stopOpacity="0.9" />
            <stop offset="70%" stopColor="#d4af37" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#0a2540" stopOpacity="0" />
          </radialGradient>

          {                                         }
          <linearGradient id="radar-beam-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(212, 175, 55, 0)" />
            <stop offset="60%" stopColor="rgba(212, 175, 55, 0.08)" />
            <stop offset="95%" stopColor="rgba(245, 215, 110, 0.28)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.55)" />
          </linearGradient>

          {                                       }
          <filter id="hub-bloom" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="hq-bloom" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5.5" result="blur1" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur2" />
            <feMerge>
              <feMergeNode in="blur2" />
              <feMergeNode in="blur1" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {                                                          }
        {!reduced && (
          <rect
            x="0"
            y="180"
            width="140"
            height="560"
            fill="url(#radar-beam-gradient)"
            className={styles.radarSweep}
          />
        )}

        {                        }
        <g className={styles.routesLayer}>
          {ROUTES.map((route, index) =>
          {
            const fromHub = HUBS[route.from];
            const toHub = HUBS[route.to];
            if (!fromHub || !toHub) return null;

            const path = arcPath(fromHub, toHub, route.lift);
            const visible = isRouteVisible(route);
            const duration = `${route.duration}s`;
            const begin = `${route.delay}s`;
            const isAir = route.mode === 'air';

            return (
              <g
                key={route.id}
                className={`${styles.routeGroup} ${visible ? styles.routeActive : styles.routeDimmed}`}
              >
                {                   }
                <path
                  d={path}
                  className={isAir ? styles.routeAirGlow : styles.routeOceanGlow}
                  fill="none"
                />

                {                        }
                <path
                  d={path}
                  className={isAir ? styles.routeAirDash : styles.routeOceanDash}
                  fill="none"
                  style={{ animationDelay: `${-(index * 0.4)}s` }}
                />

                {                                     }
                {!reduced && visible && (
                  <g className={styles.transportMarker}>
                    {                             }
                    <circle
                      r={isAir ? 9 : 8}
                      fill={isAir ? 'url(#air-comet-glow)' : 'url(#ocean-comet-glow)'}
                    >
                      <animateMotion
                        dur={duration}
                        begin={begin}
                        repeatCount="indefinite"
                        path={path}
                        rotate="auto"
                      />
                    </circle>

                    {                                    }
                    {isAir ? (
                      <path
                        d="M0,-6 L1.5,-1.5 L6,0 L6,1.5 L1.5,1.5 L1,4.5 L2.5,5.5 L2.5,6.5 L0,6 L-2.5,6.5 L-2.5,5.5 L-1,4.5 L-1.5,1.5 L-6,1.5 L-6,0 L-1.5,-1.5 Z"
                        className={styles.planeIcon}
                      >
                        <animateMotion
                          dur={duration}
                          begin={begin}
                          repeatCount="indefinite"
                          path={path}
                          rotate="auto"
                        />
                      </path>
                    ) : (

                      <path
                        d="M-5,-2 L3,-2 L5.5,0 L3,2 L-5,2 L-6,1 L-6,-1 Z"
                        className={styles.shipIcon}
                      >
                        <animateMotion
                          dur={duration}
                          begin={begin}
                          repeatCount="indefinite"
                          path={path}
                          rotate="auto"
                        />
                      </path>
                    )}
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {                                                                          }
        <g className={styles.hubsLayer}>
          {Object.values(HUBS).map((hub, index) =>
          {
            const highlighted = isHubHighlighted(hub);
            const isSelected = currentActiveHubId === hub.id;
            const delayOffset = (index * 0.25).toFixed(2);

            return (
              <g
                key={hub.id}
                className={`${styles.hubGroup} ${highlighted ? styles.hubActive : styles.hubDimmed} ${isSelected ? styles.hubSelected : ''}`}
                onMouseEnter={() => setHoveredHubId(hub.id)}
                onMouseLeave={() => setHoveredHubId(null)}
                onClick={() => handleHubClick(hub.id)}
              >
                {/* Sonar / Radar Pulse Ripple 1 */}
                {!reduced && (
                  <circle
                    cx={hub.x}
                    cy={hub.y}
                    className={`${styles.beaconWave1} ${hub.isHQ ? styles.hqWave : ''}`}
                    style={{ animationDelay: `${delayOffset}s` }}
                  />
                )}

                {/* Sonar / Radar Pulse Ripple 2 (staggered) */}
                {!reduced && (
                  <circle
                    cx={hub.x}
                    cy={hub.y}
                    className={`${styles.beaconWave2} ${hub.isHQ ? styles.hqWave : ''}`}
                    style={{ animationDelay: `${Number(delayOffset) + 0.8}s` }}
                  />
                )}

                {                                     }
                {!reduced && hub.isHQ && (
                  <circle
                    cx={hub.x}
                    cy={hub.y}
                    className={styles.beaconWave3}
                    style={{ animationDelay: `${Number(delayOffset) + 1.4}s` }}
                  />
                )}

                {                                            }
                {!reduced && (hub.isHQ || hub.status === 'priority') && (
                  <g
                    transform={`translate(${hub.x}, ${hub.y})`}
                    className={styles.sparkleGlint}
                    style={{ animationDelay: `${(index * 0.7).toFixed(1)}s` }}
                  >
                    <path
                      d="M0,-10 L2,-2 L10,0 L2,2 L0,10 L-2,2 L-10,0 L-2,-2 Z"
                      className={styles.starFlare}
                    />
                  </g>
                )}

                {                              }
                <circle
                  cx={hub.x}
                  cy={hub.y}
                  r={hub.isHQ ? 7.5 : isSelected ? 6.5 : 5}
                  className={`${styles.beaconCore} ${hub.isHQ ? styles.hqCore : ''}`}
                  filter={hub.isHQ ? 'url(#hq-bloom)' : 'url(#hub-bloom)'}
                />

                {                          }
                <circle
                  cx={hub.x}
                  cy={hub.y}
                  r={hub.isHQ ? 3.2 : 2.2}
                  className={styles.beaconCenter}
                />

                {                                                          }
                <g className={styles.labelGroup}>
                  <rect
                    x={hub.x - (hub.name.length * 3.4 + 10)}
                    y={hub.y - 25}
                    width={hub.name.length * 6.8 + 20}
                    height="17"
                    rx="8.5"
                    className={styles.labelBackground}
                  />
                  <text
                    x={hub.x}
                    y={hub.y - 13}
                    textAnchor="middle"
                    className={`${styles.labelText} ${hub.isHQ ? styles.hqLabelText : ''}`}
                  >
                    {hub.name}
                  </text>
                </g>

                {                                                 }
                <circle
                  cx={hub.x}
                  cy={hub.y}
                  r="24"
                  fill="transparent"
                  className={styles.hitArea}
                />
              </g>
            );
          })}
        </g>
      </svg>

      {                                                 }
      {currentActiveHub && (
        <aside
          className={styles.hubTelemetryCard}
          style={{
            left: `${Math.min(Math.max((currentActiveHub.x / 1024) * 100, 16), 84)}%`,
            top: `${Math.min(Math.max((currentActiveHub.y / 1024) * 100, 24), 78)}%`,
          }}
          aria-live="polite"
        >
          <div className={styles.telemetryHeader}>
            <span className={styles.telemetryCode}>{currentActiveHub.code}</span>
            <span className={styles.telemetryStatus}>
              <i className={styles.liveIndicator} />
              {currentActiveHub.isHQ ? 'GLOBAL HQ' : 'LIVE OPERATIONAL'}
            </span>
          </div>

          <h4 className={styles.telemetryTitle}>{currentActiveHub.name}</h4>
          <p className={styles.telemetryRole}>{currentActiveHub.role}</p>

          <div className={styles.telemetryStatsGrid}>
            <div className={styles.telemetryStat}>
              <span className={styles.statLabel}>Active Lanes</span>
              <span className={styles.statValue}>{currentActiveHub.activeRoutes}+</span>
            </div>
            <div className={styles.telemetryStat}>
              <span className={styles.statLabel}>Dispatch Speed</span>
              <span className={styles.statValue}>Instant</span>
            </div>
            <div className={styles.telemetryStat}>
              <span className={styles.statLabel}>Customs Clearance</span>
              <span className={styles.statValue}>Priority</span>
            </div>
          </div>

          <div className={styles.telemetryConnections}>
            <span className={styles.connLabel}>Direct Corridors:</span>
            <span className={styles.connList}>
              {currentActiveHub.connections.join(' · ')}
            </span>
          </div>

          <div className={styles.telemetryActions}>
            <Link href="/#quote" className={styles.telemetryQuoteBtn}>
              Calculate Route Rate <span>→</span>
            </Link>
          </div>
        </aside>
      )}
    </div>
  );
}
