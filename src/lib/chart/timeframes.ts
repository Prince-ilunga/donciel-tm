// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — système d'unités de temps.
// - TF natifs Deriv : 1m → 1d (granularité API directe).
// - 1W / 1M : agrégés côté client à partir des bougies 1d
//   (Deriv n'expose pas ces granularités) — limites correctes.
// - Fusion / déduplication / tri chronologique strict.
// ═════════════════════════════════════════════════════════════

import type { ChartCandle } from './types';

export interface TimeframeDef {
  id: string;
  label: string;
  /** Secondes. Pour 1w/1mo : la durée nominale (affichage) ; les bougies
   *  réelles sont agrégées depuis 1d, avec frontières calendar week/month. */
  seconds: number;
  /** Granularité à demander à Deriv (secondes). */
  derivGranularity: number;
  /** TF d'agrégation si différent de derivGranularity. */
  aggregateFrom?: number;
}

export const TIMEFRAMES: TimeframeDef[] = [
  { id: '1m', label: '1m', seconds: 60, derivGranularity: 60 },
  { id: '3m', label: '3m', seconds: 180, derivGranularity: 180 },
  { id: '5m', label: '5m', seconds: 300, derivGranularity: 300 },
  { id: '15m', label: '15m', seconds: 900, derivGranularity: 900 },
  { id: '30m', label: '30m', seconds: 1800, derivGranularity: 1800 },
  { id: '1h', label: '1h', seconds: 3600, derivGranularity: 3600 },
  { id: '2h', label: '2h', seconds: 7200, derivGranularity: 7200 },
  { id: '4h', label: '4h', seconds: 14400, derivGranularity: 14400 },
  { id: '1d', label: '1d', seconds: 86400, derivGranularity: 86400 },
  { id: '1w', label: '1w', seconds: 604800, derivGranularity: 86400, aggregateFrom: 86400 },
  { id: '1mo', label: '1mo', seconds: 2592000, derivGranularity: 86400, aggregateFrom: 86400 },
];

export function tfById(id: string): TimeframeDef | undefined {
  return TIMEFRAMES.find((t) => t.id === id);
}

export function tfBySeconds(seconds: number): TimeframeDef | undefined {
  return TIMEFRAMES.find((t) => t.seconds === seconds);
}

/** Frontière de période pour un TF natif (epoch secondes UTC). */
export function bucketStart(timeSec: number, granularity: number): number {
  return Math.floor(timeSec / granularity) * granularity;
}

/** Début de semaine ISO (lundi 00:00 UTC) contenant `timeSec`. */
export function weekStart(timeSec: number): number {
  const d = new Date(timeSec * 1000);
  const day = (d.getUTCDay() + 6) % 7; // 0 = lundi
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  return midnight - day * 86400;
}

/** Début de mois calendaire UTC contenant `timeSec`. */
export function monthStart(timeSec: number): number {
  const d = new Date(timeSec * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
}

/** Frontière de bucket selon le TF. */
export function tfBucketStart(timeSec: number, tf: TimeframeDef): number {
  if (tf.aggregateFrom === 86400 && tf.id === '1w') return weekStart(timeSec);
  if (tf.aggregateFrom === 86400 && tf.id === '1mo') return monthStart(timeSec);
  return bucketStart(timeSec, tf.derivGranularity);
}

/**
 * Agrège des bougies source (ex. 1d) vers un TF supérieur (1w, 1mo).
 * Respecte les frontières calendaires ; ignore les sources non alignées.
 */
export function aggregate(candles: ChartCandle[], tf: TimeframeDef): ChartCandle[] {
  const src = tf.aggregateFrom ?? tf.derivGranularity;
  if (src >= tf.seconds && !tf.aggregateFrom) return candles;
  const out: ChartCandle[] = [];
  let cur: ChartCandle | null = null;
  let curStart = -1;
  for (const c of candles) {
    const b = tfBucketStart(c.time, tf);
    if (!cur || b !== curStart) {
      if (cur) out.push(cur);
      curStart = b;
      cur = { time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume ?? 0 };
    } else {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      if (cur.volume !== undefined && c.volume !== undefined) cur.volume += c.volume;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Heikin Ashi à partir de bougies classiques. */
export function toHeikinAshi(candles: ChartCandle[]): ChartCandle[] {
  const out: ChartCandle[] = [];
  let prevOpen = 0;
  let prevClose = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const close = (c.open + c.high + c.low + c.close) / 4;
    const open = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
    out.push({
      time: c.time,
      open,
      close,
      high: Math.max(c.high, open, close),
      low: Math.min(c.low, open, close),
      volume: c.volume,
    });
    prevOpen = open;
    prevClose = close;
  }
  return out;
}

/**
 * Fusionne des segments historiques : tri strict croissant, suppression
 * des doublons (même epoch), sans réordonner les volumes reçus.
 */
export function mergeCandles(a: ChartCandle[], b: ChartCandle[]): ChartCandle[] {
  const map = new Map<number, ChartCandle>();
  for (const c of [...a, ...b]) map.set(c.time, c);
  return [...map.values()].sort((x, y) => x.time - y.time);
}

/** Tranche du tableau couvrant [fromTime, toTime] (bornes incluses). */
export function sliceByTime(candles: ChartCandle[], fromTime: number, toTime: number): ChartCandle[] {
  return candles.filter((c) => c.time >= fromTime && c.time <= toTime);
}
