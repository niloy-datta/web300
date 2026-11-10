'use client';

import { useState, type CSSProperties } from 'react';
import cms from '@/content/site-content.json';
import styles from './NexusControlTower.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const modes = cms.nexus.modes;
type ModeId = string;

interface ModeTelemetry
{
  leadTime: string;
  trackingType: string;
  gateways: string;
  carbonProfile: string;
}

const TELEMETRY_BY_MODE: Record<string, ModeTelemetry> = {
  ocean: {
    leadTime: '24-32 Days Port-to-Port',
    trackingType: 'Container AIS & Carrier EDI',
    gateways: 'Shanghai / Ningbo / Rotterdam / Jebel Ali',
    carbonProfile: 'Low emissions / High-volume standard',
  },
  air: {
    leadTime: '3-5 Days Airport-to-Airport',
    trackingType: 'AWB Real-time Milestone Telemetry',
    gateways: 'PVG / SZX / FRA / DXB / ORD',
    carbonProfile: 'Priority expedited / Sensitive allocation',
  },
  rail: {
    leadTime: '14-18 Days Terminal-to-Terminal',
    trackingType: 'GPS Wad & CIM/SMGS Consignment tracking',
    gateways: 'Chongqing / Xi’an / Dostyk / Duisburg',
    carbonProfile: 'Balanced transit / Low rail footprint',
  },
  road: {
    leadTime: '5-12 Days Door-to-Door Cross-Border',
    trackingType: 'TIR Electronic Carnet & Truck GPS',
    gateways: 'Pingxiang / Mohan / Alashankou / Khorgos',
    carbonProfile: 'Flexible regional feeder network',
  },
};

export default function NexusControlTower()
{
  const [mode, setMode] = useState<ModeId>('ocean');
  const active = modes.find((item) => item.id === mode) ?? modes[0];
  const telemetry = TELEMETRY_BY_MODE[mode] ?? TELEMETRY_BY_MODE.ocean;

  const mapStyle = {
    '--map-image': 'url("' + basePath + '/global-network-map.webp")',
  } as CSSProperties;

  return (
    <section className={styles.section} id="nexus">
      <div className={styles.shell}>
        <div className={styles.heading}>
          <div>
            <p className={`section-eyebrow ${styles.eyebrow}`}>{cms.nexus.eyebrow}</p>
            <h2 className="section-heading">{cms.nexus.headline}</h2>
          </div>
          <p className={styles.lede}>
            {cms.nexus.description}
          </p>
        </div>

        <div className={styles.tower}>
          <div className={styles.mapPanel} style={mapStyle}>
            <div className={styles.mapShade} />
            <div className={styles.crosshair} aria-hidden="true" />

            {                                           }
            <svg
              className={styles.radarSvg}
              viewBox="0 0 700 500"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
              focusable="false"
            >
              <defs>
                <linearGradient id="corridor-ocean-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#55e6ff" />
                  <stop offset="50%" stopColor="#e8c35a" />
                  <stop offset="100%" stopColor="#55e6ff" />
                </linearGradient>
                <linearGradient id="corridor-air-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#e8c35a" />
                  <stop offset="100%" stopColor="#55e6ff" />
                </linearGradient>
                <filter id="radar-glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {                                    }
              <circle cx="350" cy="250" r="120" className={styles.radarRing} />
              <circle cx="350" cy="250" r="210" className={styles.radarRingOuter} />
              <line x1="140" y1="250" x2="560" y2="250" className={styles.radarAxis} />
              <line x1="350" y1="50" x2="350" y2="450" className={styles.radarAxis} />

              {                                     }
              {mode === 'ocean' && (
                <g className={styles.corridorGroup}>
                  {                                                       }
                  <path
                    d="M 520,225 C 440,310 330,340 280,260 C 250,210 220,180 160,150"
                    className={styles.corridorTrack}
                  />
                  <path
                    d="M 520,225 C 440,310 330,340 280,260 C 250,210 220,180 160,150"
                    className={styles.corridorBeamOcean}
                    filter="url(#radar-glow)"
                  />
                  {                      }
                  <circle cx="520" cy="225" r="5" className={styles.originBeacon} />
                  <circle cx="380" cy="305" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="280" cy="260" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="160" cy="150" r="5" className={styles.destBeacon} />
                </g>
              )}

              {mode === 'air' && (
                <g className={styles.corridorGroup}>
                  {                              }
                  <path
                    d="M 530,220 Q 340,90 170,140"
                    className={styles.corridorTrack}
                  />
                  <path
                    d="M 530,220 Q 340,90 170,140"
                    className={styles.corridorBeamAir}
                    filter="url(#radar-glow)"
                  />
                  {                               }
                  <path
                    d="M 530,220 Q 400,160 300,245"
                    className={styles.corridorTrackSecondary}
                  />
                  <circle cx="530" cy="220" r="5" className={styles.originBeacon} />
                  <circle cx="350" cy="130" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="170" cy="140" r="5" className={styles.destBeacon} />
                  <circle cx="300" cy="245" r="4" className={styles.destBeacon} />
                </g>
              )}

              {mode === 'rail' && (
                <g className={styles.corridorGroup}>
                  {                                    }
                  <path
                    d="M 500,230 L 420,195 L 340,180 L 260,175 L 180,145"
                    className={styles.corridorTrack}
                  />
                  <path
                    d="M 500,230 L 420,195 L 340,180 L 260,175 L 180,145"
                    className={styles.corridorBeamRail}
                    filter="url(#radar-glow)"
                  />
                  <circle cx="500" cy="230" r="5" className={styles.originBeacon} />
                  <circle cx="420" cy="195" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="340" cy="180" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="260" cy="175" r="3.5" className={styles.waypointBeacon} />
                  <circle cx="180" cy="145" r="5" className={styles.destBeacon} />
                </g>
              )}

              {mode === 'road' && (
                <g className={styles.corridorGroup}>
                  {                                  }
                  <path
                    d="M 510,235 Q 460,270 410,295"
                    className={styles.corridorTrack}
                  />
                  <path
                    d="M 510,235 Q 460,270 410,295"
                    className={styles.corridorBeamRoad}
                    filter="url(#radar-glow)"
                  />
                  <path
                    d="M 510,235 Q 420,210 320,205"
                    className={styles.corridorTrackSecondary}
                  />
                  <circle cx="510" cy="235" r="5" className={styles.originBeacon} />
                  <circle cx="410" cy="295" r="4.5" className={styles.destBeacon} />
                  <circle cx="320" cy="205" r="4.5" className={styles.destBeacon} />
                </g>
              )}
            </svg>

            {                        }
            <div className={styles.nodeChina}><span />CHINA</div>
            <div className={styles.nodeEurope}><span />EUROPE</div>
            <div className={styles.nodeMiddleEast}><span />MIDDLE EAST</div>
            <div className={styles.nodeAfrica}><span />AFRICA</div>
            <div className={styles.signalOne} aria-hidden="true" />
            <div className={styles.signalTwo} aria-hidden="true" />

            <div className={styles.mapHud}>
              <span>NETWORK VIEW</span>
              <strong>{active.label.toUpperCase()}</strong>
            </div>

            {                           }
            <div className={styles.telemetryBar}>
              <div className={styles.telemetryItem}>
                <small>BENCHMARK LEAD TIME</small>
                <span>{telemetry.leadTime}</span>
              </div>
              <div className={styles.telemetryItem}>
                <small>TRACKING PROTOCOL</small>
                <span>{telemetry.trackingType}</span>
              </div>
              <div className={styles.telemetryItem}>
                <small>PRIMARY GATEWAYS</small>
                <span>{telemetry.gateways}</span>
              </div>
            </div>

            <div className={styles.mapLegend}>
              <span><i className={styles.legendOrigin} /> Origin network</span>
              <span><i className={styles.legendRoute} /> Representative route</span>
            </div>
          </div>

          <div className={styles.controlPanel}>
            <div className={styles.tabs} role="tablist" aria-label="Freight modes">
              {modes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  className={mode === item.id ? styles.activeTab : styles.tab}
                  onClick={() => setMode(item.id)}
                >
                  <span>{item.label}</span>
                  <small>{item.code}</small>
                </button>
              ))}
            </div>

            <div className={styles.routeCard}>
              <div className={styles.routeMeta}>
                <span>SELECTED CORRIDOR</span>
                <strong>{active.route}</strong>
              </div>
              <p>{active.focus}</p>
            </div>

            <div className={styles.milestones}>
              {active.steps.map((step, index) => (
                <div className={styles.milestone} key={step}>
                  <span className={styles.stepIndex}>0{index + 1}</span>
                  <div>
                    <small>{index === 0 ? 'START' : index === active.steps.length - 1 ? 'HANDOFF' : 'MILESTONE'}</small>
                    <strong>{step}</strong>
                  </div>
                  <span className={styles.stepState} aria-hidden="true">↗</span>
                </div>
              ))}
            </div>

            <a href="#quote" className={styles.quoteAction}>
              {cms.nexus.actionLabel} <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
