'use client';

import { useState } from 'react';
import { COUNTRY_CENTERS } from './countries';
import { flag, formatNumber } from './format';
import type { SeriesPoint, TopRow } from './api';
import styles from './analytics.module.css';

export function Skeleton({ height = 120 }:
{ height?: number })
{
  return <div className={styles.skeleton} style={{ height }} aria-hidden="true" />;
}

export function Empty({ children }:
{ children: React.ReactNode })
{
  return <div className={styles.empty}>{children}</div>;
}

/** Traffic over time. Hover or focus a point to read its exact value. */
export function LineChart({ points, metric, hourly }:
{ points: SeriesPoint[]; metric: 'page_views' | 'visitors' | 'sessions'; hourly: boolean })
{
  const [hover, setHover] = useState<number | null>(null);
  const width = 760;
  const height = 240;
  const pad = { left: 44, right: 14, top: 16, bottom: 28 };
  const max = Math.max(1, ...points.map((point) => point[metric]));
  const x = (index: number) => pad.left + (points.length <= 1 ? (width - pad.left - pad.right) / 2 : (index / (points.length - 1)) * (width - pad.left - pad.right));
  const y = (value: number) => pad.top + (1 - value / max) * (height - pad.top - pad.bottom);
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[metric]).toFixed(1)}`).join(' ');
  const area = points.length ? `${line} L${x(points.length - 1).toFixed(1)},${height - pad.bottom} L${x(0).toFixed(1)},${height - pad.bottom} Z` : '';
  const ticks = [0, 0.5, 1].map((fraction) => Math.round(max * fraction));
  const label = (iso: string) => new Date(iso).toLocaleString('en', hourly ? { hour: 'numeric', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' });
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const active = hover !== null ? points[hover] : null;

  return <div className={styles.chartWrap}>
    <svg viewBox={`0 0 ${width} ${height}`} className={styles.chart} role="img" aria-label="Traffic over time" onMouseLeave={() => setHover(null)}>
      {ticks.map((tick) => <g key={tick}><line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className={styles.gridLine} /><text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className={styles.axis}>{formatNumber(tick)}</text></g>)}
      {area && <path d={area} className={styles.area} />}
      {line && <path d={line} className={styles.line} fill="none" />}
      {points.map((point, index) => <g key={point.bucket}>
        {index % labelEvery === 0 && <text x={x(index)} y={height - 8} textAnchor="middle" className={styles.axis}>{label(point.bucket)}</text>}
        <circle cx={x(index)} cy={y(point[metric])} r={hover === index ? 5 : 3} className={styles.dot} />
        <rect x={x(index) - 12} y={pad.top} width={24} height={height - pad.top - pad.bottom} fill="transparent" tabIndex={0} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} aria-label={`${label(point.bucket)}: ${point[metric]}`} />
      </g>)}
    </svg>
    {active && <div className={styles.tooltip}><strong>{label(active.bucket)}</strong><span>{formatNumber(active.page_views)} page views</span><span>{formatNumber(active.visitors)} visitors</span><span>{formatNumber(active.sessions)} sessions</span></div>}
  </div>;
}

/** Ranked list with proportional bars. */
export function BarList({ rows, valueLabel = 'Views', showFlag = false, extraLabel, formatExtra }:
{ rows: TopRow[]; valueLabel?: string; showFlag?: boolean; extraLabel?: string; formatExtra?: (value: string | number) => string })
{
  const max = Math.max(1, ...rows.map((row) => row.views));
  return <table className={styles.table}>
    <thead><tr><th>Name</th><th className={styles.num}>{valueLabel}</th><th className={styles.num}>Visitors</th>{extraLabel && <th className={styles.num}>{extraLabel}</th>}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.label}>
      <td><div className={styles.barCell}><span className={styles.bar} style={{ width: `${(row.views / max) * 100}%` }} /><span className={styles.barLabel}>{showFlag && typeof row.extra === 'string' && flag(row.extra)} {row.label}</span></div></td>
      <td className={styles.num}>{formatNumber(row.views)}</td>
      <td className={styles.num}>{formatNumber(row.visitors)}</td>
      {extraLabel && <td className={styles.num}>{row.extra === null || row.extra === undefined ? '—' : formatExtra ? formatExtra(row.extra) : String(row.extra)}</td>}
    </tr>)}</tbody>
  </table>;
}

/** Bubbles on a latitude and longitude grid. Bubble centres are country centres, so this shows spread, not exact places. */
export function WorldBubbles({ rows }:
{ rows: TopRow[] })
{
  const width = 760;
  const height = 380;
  const project = (lat: number, lon: number) => ({ x: ((lon + 180) / 360) * width, y: ((90 - lat) / 180) * height });
  const plotted = rows.flatMap((row) =>
  {
    const code = typeof row.extra === 'string' ? row.extra.toUpperCase() : '';
    const center = COUNTRY_CENTERS[code];
    return center ? [{ row, code, ...project(center[0], center[1]) }] : [];
  });
  const max = Math.max(1, ...plotted.map((item) => item.row.views));
  const meridians = [-120, -60, 0, 60, 120];
  const parallels = [-60, -30, 0, 30, 60];
  return <svg viewBox={`0 0 ${width} ${height}`} className={styles.map} role="img" aria-label="Visitor countries">
    {meridians.map((lon) => <line key={`m${lon}`} x1={project(0, lon).x} x2={project(0, lon).x} y1={0} y2={height} className={styles.gridLine} />)}
    {parallels.map((lat) => <line key={`p${lat}`} x1={0} x2={width} y1={project(lat, 0).y} y2={project(lat, 0).y} className={styles.gridLine} />)}
    {plotted.map((item) => <g key={item.code}>
      <circle cx={item.x} cy={item.y} r={6 + Math.sqrt(item.row.views / max) * 22} className={styles.bubble}><title>{`${item.row.label}: ${item.row.views} page views`}</title></circle>
      <text x={item.x} y={item.y + 4} textAnchor="middle" className={styles.bubbleLabel}>{item.code}</text>
    </g>)}
  </svg>;
}
