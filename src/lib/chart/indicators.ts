// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — moteur d'indicateurs intégrés.
// Chaque indicateur est un module autonome (def + calc pur), sans
// dépendance UI. Les calculs sont déterministes et documentés.
// Structure de marché : règles explicites (pas de classification
// subjective présentée comme objective).
// ═════════════════════════════════════════════════════════════

import type { ChartCandle, IndicatorDefinition, IndicatorResult, IndicatorSeries } from './types';

// ─── Utilitaires de calcul ──────────────────────────────────

const nz = (v: number | undefined | null): number => (v === undefined || v === null || !Number.isFinite(v) ? 0 : v);

export function sma(values: Array<number | null>, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) { sum = 0; count = 0; continue; }
    sum += v; count++;
    if (count > period) { sum -= values[i - period] as number; count = period; }
    if (count === period) out[i] = sum / period;
  }
  return out;
}

export function ema(values: Array<number | null>, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  let seedSum = 0;
  let seedCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) continue;
    if (prev === null) {
      seedSum += v; seedCount++;
      if (seedCount === period) {
        prev = seedSum / period;
        out[i] = prev;
      }
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

export function wma(values: Array<number | null>, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i++) {
    let acc = 0;
    let ok = true;
    for (let j = 0; j < period; j++) {
      const v = values[i - period + 1 + j];
      if (v === null) { ok = false; break; }
      acc += v * (j + 1);
    }
    if (ok) out[i] = acc / denom;
  }
  return out;
}

/** RSI de Wilder. */
export function rsi(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  let avgG = gain / period;
  let avgL = loss / period;
  out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgG = (avgG * (period - 1) + Math.max(d, 0)) / period;
    avgL = (avgL * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

/** True Range → ATR (lissage de Wilder). */
export function atr(candles: ChartCandle[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const tr: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].close;
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  let acc = 0;
  for (let i = 1; i <= period; i++) acc += tr[i];
  let prev = acc / period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function stdev(values: Array<number | null>, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let ok = true;
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const v = values[j];
      if (v === null) { ok = false; break; }
      sum += v;
    }
    if (!ok) continue;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += ((values[j] as number) - mean) ** 2;
    out[i] = Math.sqrt(sq / period);
  }
  return out;
}

function toSeries(name: string, data: Array<number | null>, candles: ChartCandle[], opts: Partial<IndicatorSeries> = {}): IndicatorSeries {
  return {
    name,
    kind: 'line',
    color: '#6B7280',
    data: data.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'],
    ...opts,
  };
}

const C = {
  blue: '#3B82F6',
  orange: '#F59E0B',
  green: '#16A34A',
  red: '#DC2626',
  purple: '#8B5CF6',
  teal: '#14B8A6',
  gray: '#6B7280',
};

// ─── Définitions ────────────────────────────────────────────

export const INDICATOR_DEFS: IndicatorDefinition[] = [
  {
    id: 'sma',
    name: 'SMA — Moyenne mobile simple',
    description: 'Moyenne arithmétique des N dernières closes.',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 20, min: 2, max: 500 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.blue },
    ],
    calc: (candles, p) => ({
      series: [toSeries(`SMA ${p.period}`, sma(candles.map((c) => c.close), p.period as number), candles, { color: String(p.color), lineWidth: 2 })],
    }),
  },
  {
    id: 'ema',
    name: 'EMA — Moyenne mobile exponentielle',
    description: 'Moyenne pondérée exponentiellement (réagit plus vite aux prix récents).',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 21, min: 2, max: 500 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.orange },
    ],
    calc: (candles, p) => ({
      series: [toSeries(`EMA ${p.period}`, ema(candles.map((c) => c.close), p.period as number), candles, { color: String(p.color), lineWidth: 2 })],
    }),
  },
  {
    id: 'wma',
    name: 'WMA — Moyenne mobile pondérée',
    description: 'Moyenne avec poids croissants (1..N) sur la fenêtre.',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 20, min: 2, max: 500 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.purple },
    ],
    calc: (candles, p) => ({
      series: [toSeries(`WMA ${p.period}`, wma(candles.map((c) => c.close), p.period as number), candles, { color: String(p.color), lineWidth: 2 })],
    }),
  },
  {
    id: 'vwap',
    name: 'VWAP',
    description: 'Prix moyen pondéré par les volumes — réinitialisé chaque jour UTC. Nécessite un volume réel.',
    version: '1.0.0',
    overlay: true,
    needsVolume: true,
    params: [{ key: 'color', label: 'Couleur', type: 'color', default: C.teal }],
    calc: (candles, p) => {
      const out: Array<{ time: number; value: number }> = [];
      let day = -1;
      let pv = 0;
      let vol = 0;
      for (const c of candles) {
        const d = Math.floor(c.time / 86400);
        if (d !== day) { day = d; pv = 0; vol = 0; }
        const v = nz(c.volume);
        pv += ((c.high + c.low + c.close) / 3) * v;
        vol += v;
        if (vol > 0) out.push({ time: c.time, value: pv / vol });
      }
      return { series: [{ name: 'VWAP', kind: 'line', color: String(p.color), lineWidth: 2, data: out }] };
    },
  },
  {
    id: 'rsi',
    name: 'RSI',
    description: 'Relative Strength Index (lissage de Wilder). Panneau 0-100 avec lignes 30/70.',
    version: '1.0.0',
    overlay: false,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 14, min: 2, max: 200 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.purple },
    ],
    calc: (candles, p) => ({
      series: [toSeries(`RSI ${p.period}`, rsi(candles.map((c) => c.close), p.period as number), candles, { color: String(p.color), lineWidth: 2 })],
    }),
  },
  {
    id: 'macd',
    name: 'MACD',
    description: 'EMA(rapide) − EMA(lente), signal EMA du MACD, histogramme. Panneau séparé.',
    version: '1.0.0',
    overlay: false,
    params: [
      { key: 'fast', label: 'EMA rapide', type: 'number', default: 12, min: 2, max: 200 },
      { key: 'slow', label: 'EMA lente', type: 'number', default: 26, min: 2, max: 400 },
      { key: 'signal', label: 'Signal', type: 'number', default: 9, min: 2, max: 200 },
      { key: 'colorLine', label: 'Couleur MACD', type: 'color', default: C.blue },
      { key: 'colorSignal', label: 'Couleur signal', type: 'color', default: C.orange },
      { key: 'colorHist', label: 'Couleur histogramme', type: 'color', default: C.gray },
    ],
    calc: (candles, p) => {
      const closes = candles.map((c) => c.close);
      const fast = ema(closes, p.fast as number);
      const slow = ema(closes, p.slow as number);
      const macdLine = fast.map((v, i) => (v !== null && slow[i] !== null ? v - (slow[i] as number) : null));
      const signal = ema(macdLine, p.signal as number);
      const hist = macdLine.map((v, i) => (v !== null && signal[i] !== null ? v - (signal[i] as number) : null));
      return {
        series: [
          { name: 'Histogramme', kind: 'histogram', color: String(p.colorHist), base: 0, data: hist.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'] },
          toSeries(`MACD(${p.fast},${p.slow})`, macdLine, candles, { color: String(p.colorLine), lineWidth: 2 }),
          toSeries(`Signal(${p.signal})`, signal, candles, { color: String(p.colorSignal), lineWidth: 2 }),
        ],
      };
    },
  },
  {
    id: 'stochastic',
    name: 'Stochastique',
    description: '%K = position du close dans le range N bougies (lissé), %D = SMA de %K. Panneau 0-100.',
    version: '1.0.0',
    overlay: false,
    params: [
      { key: 'k', label: '%K période', type: 'number', default: 14, min: 2, max: 200 },
      { key: 'd', label: '%D lissage', type: 'number', default: 3, min: 1, max: 50 },
      { key: 'smooth', label: 'Lissage %K', type: 'number', default: 3, min: 1, max: 50 },
      { key: 'colorK', label: 'Couleur %K', type: 'color', default: C.blue },
      { key: 'colorD', label: 'Couleur %D', type: 'color', default: C.orange },
    ],
    calc: (candles, p) => {
      const kP = p.k as number;
      const rawK: Array<number | null> = candles.map((c, i) => {
        if (i < kP - 1) return null;
        let hh = -Infinity;
        let ll = Infinity;
        for (let j = i - kP + 1; j <= i; j++) {
          hh = Math.max(hh, candles[j].high);
          ll = Math.min(ll, candles[j].low);
        }
        if (hh === ll) return 50;
        return ((c.close - ll) / (hh - ll)) * 100;
      });
      const kLine = sma(rawK, p.smooth as number);
      const dLine = sma(kLine, p.d as number);
      return {
        series: [
          toSeries(`%K(${kP})`, kLine, candles, { color: String(p.colorK), lineWidth: 2 }),
          toSeries(`%D(${p.d})`, dLine, candles, { color: String(p.colorD), lineWidth: 1 }),
        ],
      };
    },
  },
  {
    id: 'cci',
    name: 'CCI',
    description: 'Commodity Channel Index : écart du prix typique à sa moyenne, normalisé par 0,015×écart moyen.',
    version: '1.0.0',
    overlay: false,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 20, min: 2, max: 200 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.teal },
    ],
    calc: (candles, p) => {
      const period = p.period as number;
      const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
      const smaTp = sma(tp, period);
      const out: Array<number | null> = new Array(candles.length).fill(null);
      for (let i = period - 1; i < candles.length; i++) {
        const m = smaTp[i];
        if (m === null) continue;
        let meanDev = 0;
        for (let j = i - period + 1; j <= i; j++) meanDev += Math.abs(tp[j] - m);
        meanDev /= period;
        out[i] = meanDev === 0 ? 0 : (tp[i] - m) / (0.015 * meanDev);
      }
      return { series: [toSeries(`CCI ${period}`, out, candles, { color: String(p.color), lineWidth: 2 })] };
    },
  },
  {
    id: 'atr',
    name: 'ATR',
    description: 'Average True Range (lissage de Wilder) — mesure la volatilité. Panneau séparé.',
    version: '1.0.0',
    overlay: false,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 14, min: 2, max: 200 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.orange },
    ],
    calc: (candles, p) => ({
      series: [toSeries(`ATR ${p.period}`, atr(candles, p.period as number), candles, { color: String(p.color), lineWidth: 2 })],
    }),
  },
  {
    id: 'bollinger',
    name: 'Bandes de Bollinger',
    description: 'SMA ± k × écart-type. Overlay avec remplissage de bande.',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 20, min: 2, max: 400 },
      { key: 'mult', label: 'Multiplicateur', type: 'number', default: 2, min: 0.5, max: 6, step: 0.1 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.blue },
    ],
    calc: (candles, p) => {
      const closes = candles.map((c) => c.close);
      const mid = sma(closes, p.period as number);
      const sd = stdev(closes, p.period as number);
      const mult = p.mult as number;
      const upper = mid.map((v, i) => (v !== null && sd[i] !== null ? v + mult * (sd[i] as number) : null));
      const lower = mid.map((v, i) => (v !== null && sd[i] !== null ? v - mult * (sd[i] as number) : null));
      const fill = `${String(p.color)}14`;
      return {
        series: [
          { name: 'Sup', kind: 'line', color: String(p.color), lineWidth: 1, fillTop: fill, fillBottom: fill, data: upper.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'] },
          toSeries('Médiane', mid, candles, { color: String(p.color), lineWidth: 1 }),
          { name: 'Inf', kind: 'line', color: String(p.color), lineWidth: 1, data: lower.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'] },
        ],
      };
    },
  },
  {
    id: 'keltner',
    name: 'Canaux de Keltner',
    description: 'EMA ± k × ATR. Overlay avec remplissage de bande.',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'period', label: 'Période EMA', type: 'number', default: 20, min: 2, max: 400 },
      { key: 'mult', label: 'Multiplicateur ATR', type: 'number', default: 2, min: 0.5, max: 6, step: 0.1 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.green },
    ],
    calc: (candles, p) => {
      const mid = ema(candles.map((c) => c.close), p.period as number);
      const a = atr(candles, p.period as number);
      const mult = p.mult as number;
      const upper = mid.map((v, i) => (v !== null && a[i] !== null ? v + mult * (a[i] as number) : null));
      const lower = mid.map((v, i) => (v !== null && a[i] !== null ? v - mult * (a[i] as number) : null));
      const fill = `${String(p.color)}14`;
      return {
        series: [
          { name: 'Sup', kind: 'line', color: String(p.color), lineWidth: 1, fillTop: fill, fillBottom: fill, data: upper.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'] },
          toSeries('EMA', mid, candles, { color: String(p.color), lineWidth: 1 }),
          { name: 'Inf', kind: 'line', color: String(p.color), lineWidth: 1, data: lower.map((v, i) => (v !== null ? { time: candles[i].time, value: v } : null)).filter(Boolean) as IndicatorSeries['data'] },
        ],
      };
    },
  },
  {
    id: 'volume',
    name: 'Volume',
    description: 'Volume échangé par bougie, coloré selon la direction du close. Nécessite un volume réel.',
    version: '1.0.0',
    overlay: false,
    needsVolume: true,
    params: [{ key: 'up', label: 'Couleur hausse', type: 'color', default: C.green }, { key: 'down', label: 'Couleur baisse', type: 'color', default: C.red }],
    calc: (candles, p) => ({
      series: [{
        name: 'Volume',
        kind: 'histogram',
        color: C.gray,
        base: 0,
        data: candles.filter((c) => nz(c.volume) > 0).map((c) => ({ time: c.time, value: nz(c.volume), _up: c.close >= c.open })).map(({ time, value, _up }) => ({ time, value, color: _up ? String(p.up) : String(p.down) })) as IndicatorSeries['data'],
      }],
    }),
  },
  {
    id: 'obv',
    name: 'OBV — On-Balance Volume',
    description: 'Volume cumulé signé par la direction du close. Nécessite un volume réel.',
    version: '1.0.0',
    overlay: false,
    needsVolume: true,
    params: [{ key: 'color', label: 'Couleur', type: 'color', default: C.purple }],
    calc: (candles, p) => {
      const out: Array<{ time: number; value: number }> = [];
      let obv = 0;
      for (let i = 0; i < candles.length; i++) {
        const v = nz(candles[i].volume);
        if (i === 0) obv = v;
        else obv += candles[i].close > candles[i - 1].close ? v : candles[i].close < candles[i - 1].close ? -v : 0;
        out.push({ time: candles[i].time, value: obv });
      }
      return { series: [{ name: 'OBV', kind: 'line', color: String(p.color), lineWidth: 2, data: out }] };
    },
  },
  {
    id: 'mfi',
    name: 'MFI — Money Flow Index',
    description: 'RSI pondéré par les volumes (0-100). Nécessite un volume réel.',
    version: '1.0.0',
    overlay: false,
    needsVolume: true,
    params: [
      { key: 'period', label: 'Période', type: 'number', default: 14, min: 2, max: 200 },
      { key: 'color', label: 'Couleur', type: 'color', default: C.blue },
    ],
    calc: (candles, p) => {
      const period = p.period as number;
      const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
      const out: Array<number | null> = new Array(candles.length).fill(null);
      for (let i = period; i < candles.length; i++) {
        let pos = 0;
        let neg = 0;
        for (let j = i - period + 1; j <= i; j++) {
          const flow = tp[j] * nz(candles[j].volume);
          if (tp[j] > tp[j - 1]) pos += flow; else if (tp[j] < tp[j - 1]) neg += flow;
        }
        out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
      }
      return { series: [toSeries(`MFI ${period}`, out, candles, { color: String(p.color), lineWidth: 2 })] };
    },
  },
  {
    id: 'swings',
    name: 'Swing High / Swing Low',
    description: 'Pivots confirmés : plus haut/plus bas strict des N bougies de chaque côté. Marqueurs (règle explicite, confirmés après N bougies).',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'left', label: 'Bougies à gauche', type: 'number', default: 5, min: 1, max: 50 },
      { key: 'right', label: 'Bougies à droite', type: 'number', default: 5, min: 1, max: 50 },
      { key: 'colorHigh', label: 'Couleur hauts', type: 'color', default: C.red },
      { key: 'colorLow', label: 'Couleur bas', type: 'color', default: C.green },
    ],
    calc: (candles, p) => {
      const L = p.left as number;
      const R = p.right as number;
      const markers: IndicatorResult['markers'] = [];
      for (let i = L; i < candles.length - R; i++) {
        let isHigh = true;
        let isLow = true;
        for (let j = i - L; j <= i + R; j++) {
          if (j === i) continue;
          if (candles[j].high >= candles[i].high) isHigh = false;
          if (candles[j].low <= candles[i].low) isLow = false;
        }
        if (isHigh) markers.push({ time: candles[i].time, position: 'aboveBar', shape: 'arrowDown', text: 'SH', color: String(p.colorHigh) });
        if (isLow) markers.push({ time: candles[i].time, position: 'belowBar', shape: 'arrowUp', text: 'SL', color: String(p.colorLow) });
      }
      return { series: [], markers };
    },
  },
  {
    id: 'structure',
    name: 'Structure de marché — Support / Résistance / BOS / CHoCH',
    description: 'Règles explicites : pivots confirmés (N à gauche/droite) → niveaux regroupés (±0,5 ATR) = S/R (lignes horizontales) ; cassure du dernier pivot haut/bas par le close = BOS ; première cassure contre la direction dominante = CHoCH. Marqueurs + lignes de niveaux.',
    version: '1.0.0',
    overlay: true,
    params: [
      { key: 'left', label: 'Pivot gauche', type: 'number', default: 5, min: 1, max: 50 },
      { key: 'right', label: 'Pivot droite', type: 'number', default: 5, min: 1, max: 50 },
      { key: 'atrPeriod', label: 'ATR (regroupement)', type: 'number', default: 14, min: 2, max: 200 },
      { key: 'showLevels', label: 'Afficher niveaux (1/0)', type: 'number', default: 1, min: 0, max: 1 },
    ],
    calc: (candles, p) => {
      const L = p.left as number;
      const R = p.right as number;
      const a = atr(candles, p.atrPeriod as number);
      const levels: Array<{ price: number; kind: 'S' | 'R'; from: number }> = [];
      const markers: IndicatorResult['markers'] = [];

      // 1. Pivots confirmés (n'apparaissent qu'après R bougies — pas d'anticipation).
      const pivots: Array<{ i: number; price: number; kind: 'H' | 'L' }> = [];
      for (let i = L; i < candles.length - R; i++) {
        let isHigh = true;
        let isLow = true;
        for (let j = i - L; j <= i + R; j++) {
          if (j === i) continue;
          if (candles[j].high >= candles[i].high) isHigh = false;
          if (candles[j].low <= candles[i].low) isLow = false;
        }
        if (isHigh) pivots.push({ i, price: candles[i].high, kind: 'H' });
        if (isLow) pivots.push({ i, price: candles[i].low, kind: 'L' });
      }

      // 2. Regroupement des niveaux (± 0,5 × ATR au moment du pivot).
      const tol = (i: number) => 0.5 * (a[i] ?? 0);
      for (const pv of pivots) {
        const t = tol(pv.i);
        const found = levels.find((lv) => Math.abs(lv.price - pv.price) <= t && lv.kind === (pv.kind === 'H' ? 'R' : 'S'));
        if (!found) levels.push({ price: pv.price, kind: pv.kind === 'H' ? 'R' : 'S', from: candles[pv.i].time });
      }

      // 3. Séquence de cassures (BOS / CHoCH) — close au-delà du dernier pivot.
      let lastHigh: number | null = null;
      let lastLow: number | null = null;
      let dir: 1 | -1 | 0 = 0; // 1 = haussier après BOS haut, -1 = baissier
      let pivotIdx = 0;
      for (let i = 0; i < candles.length; i++) {
        while (pivotIdx < pivots.length && pivots[pivotIdx].i + R <= i) {
          const pv = pivots[pivotIdx];
          if (pv.kind === 'H') lastHigh = pv.price; else lastLow = pv.price;
          pivotIdx++;
        }
        const c = candles[i].close;
        if (lastHigh !== null && c > lastHigh) {
          markers.push({ time: candles[i].time, position: 'belowBar', shape: 'arrowUp', text: dir === -1 ? 'CHoCH' : 'BOS', color: C.green });
          dir = 1; lastHigh = null;
        } else if (lastLow !== null && c < lastLow) {
          markers.push({ time: candles[i].time, position: 'aboveBar', shape: 'arrowDown', text: dir === 1 ? 'CHoCH' : 'BOS', color: C.red });
          dir = -1; lastLow = null;
        }
      }

      const series: IndicatorSeries[] = [];
      if ((p.showLevels as number) >= 1) {
        for (const lv of levels.slice(-24)) {
          series.push({
            name: lv.kind === 'R' ? 'Résistance' : 'Support',
            kind: 'line',
            color: lv.kind === 'R' ? `${C.red}99` : `${C.green}99`,
            lineWidth: 1,
            data: candles.filter((c) => c.time >= lv.from).map((c) => ({ time: c.time, value: lv.price })),
          });
        }
      }
      return { series, markers };
    },
  },
];

export function getIndicatorDef(id: string): IndicatorDefinition | undefined {
  return INDICATOR_DEFS.find((d) => d.id === id);
}

/** true si au moins une bougie porte un volume > 0 (sinon on cache les indicateurs de volume). */
export function hasMeaningfulVolume(candles: ChartCandle[]): boolean {
  for (let i = Math.max(0, candles.length - 50); i < candles.length; i++) {
    if (nz(candles[i].volume) > 0) return true;
  }
  return false;
}

/** Applique les params par défaut d'une définition. */
export function defaultParams(def: IndicatorDefinition): Record<string, number | string> {
  const p: Record<string, number | string> = {};
  for (const pd of def.params) p[pd.key] = pd.default;
  return p;
}
