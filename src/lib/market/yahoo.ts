// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — source « Marchés publics » (Yahoo Finance).
// Cours réels sans clé ni compte : endpoint public /v8/finance/chart.
// - Mapping symboles Deriv → Yahoo (frxXAUUSD → XAUUSD=X …) et
//   passage direct des codes Yahoo (XAUUSD=X, BTC-USD, ^DJI…).
// - Unités de temps non natives côté Yahoo (3m, 10m, 2h, 4h, 8h)
//   agrégées depuis les bougies natives : données réelles, regroupées.
// - Cache mémoire + repli query1↔query2 pour encaisser les 429.
// Utilisée par la route /api/market/candles (côté serveur uniquement).
// ═════════════════════════════════════════════════════════════

import type { ChartCandle } from '@/lib/chart/types';

// ─── Symboles : codes applicatifs (Deriv/TradingView) → Yahoo ───

export const YAHOO_SYMBOL_MAP: Record<string, string> = {
  // Forex (codes Deriv frx*)
  frxXAUUSD: 'XAUUSD=X',
  frxXAGUSD: 'XAGUSD=X',
  frxEURUSD: 'EURUSD=X',
  frxGBPUSD: 'GBPUSD=X',
  frxUSDJPY: 'USDJPY=X',
  frxUSDCHF: 'USDCHF=X',
  frxAUDUSD: 'AUDUSD=X',
  frxNZDUSD: 'NZDUSD=X',
  frxUSDCAD: 'USDCAD=X',
  frxEURGBP: 'EURGBP=X',
  frxEURJPY: 'EURJPY=X',
  frxAUDCAD: 'AUDCAD=X',
  // Crypto (codes Deriv cry*)
  cryBTCUSD: 'BTC-USD',
  cryETHUSD: 'ETH-USD',
  cryXRPUSD: 'XRP-USD',
  cryLTCUSD: 'LTC-USD',
  cryBCHUSD: 'BCH-USD',
  cryDOGEUSD: 'DOGE-USD',
  crySOLUSD: 'SOL-USD',
  cryADAUSD: 'ADA-USD',
  cryDOTUSD: 'DOT-USD',
  cryLINKUSD: 'LINK-USD',
  // Indices & matières premières (codes TradingView du repli instruments)
  NAS100: '^NDX',
  US30: '^DJI',
  SPX500: '^GSPC',
  DE40: '^GDAXI',
  UK100: '^FTSE',
  JPN225: '^N225',
  USOIL: 'CL=F',
};

/**
 * Symbole Yahoo pour un code applicatif. Codes déjà Yahoo (présence de
 * `=`, `^` ou `-`) passent tels quels ; actif inconnu → null (non couvert).
 */
export function yahooSymbolFor(symbol: string): string | null {
  const s = symbol.trim();
  if (!s) return null;
  if (YAHOO_SYMBOL_MAP[s]) return YAHOO_SYMBOL_MAP[s];
  return /[=^-]/.test(s) ? s : null;
}

/** Liste publique stable pour le sélecteur d'actifs (repli instruments). */
export const PUBLIC_INSTRUMENTS: Array<{ symbol: string; displayName: string }> = [
  { symbol: 'frxXAUUSD', displayName: 'XAUUSD' },
  { symbol: 'frxXAGUSD', displayName: 'XAGUSD' },
  { symbol: 'frxEURUSD', displayName: 'EURUSD' },
  { symbol: 'frxGBPUSD', displayName: 'GBPUSD' },
  { symbol: 'frxUSDJPY', displayName: 'USDJPY' },
  { symbol: 'frxUSDCHF', displayName: 'USDCHF' },
  { symbol: 'frxAUDUSD', displayName: 'AUDUSD' },
  { symbol: 'frxNZDUSD', displayName: 'NZDUSD' },
  { symbol: 'frxUSDCAD', displayName: 'USDCAD' },
  { symbol: 'frxEURGBP', displayName: 'EURGBP' },
  { symbol: 'frxEURJPY', displayName: 'EURJPY' },
  { symbol: 'frxAUDCAD', displayName: 'AUDCAD' },
  { symbol: 'cryBTCUSD', displayName: 'BTCUSD' },
  { symbol: 'cryETHUSD', displayName: 'ETHUSD' },
  { symbol: 'cryXRPUSD', displayName: 'XRPUSD' },
  { symbol: 'cryLTCUSD', displayName: 'LTCUSD' },
  { symbol: 'crySOLUSD', displayName: 'SOLUSD' },
  { symbol: 'cryDOGEUSD', displayName: 'DOGEUSD' },
];

// ─── Unités de temps : granularité applicative → intervalle Yahoo ───

export interface GranularityPlan {
  /** Granularité cible demandée par la charte (secondes). */
  gSec: number;
  /** Intervalle natif Yahoo à télécharger. */
  baseInterval: '1m' | '2m' | '5m' | '15m' | '30m' | '60m' | '1d';
  /** Facteur d'agrégation (1 = natif). */
  factor: number;
  /** Plage demandée pour un chargement « latest » (sans curseur end). */
  range: '5d' | '7d' | '1mo' | '3mo' | '1y' | '2y';
}

/** Plafond de la fenêtre paginée par intervalle de base (limites Yahoo). */
const MAX_WINDOW_SEC: Record<GranularityPlan['baseInterval'], number> = {
  '1m': 6 * 86400, // Yahoo : 1m limité aux 7 derniers jours
  '2m': 30 * 86400,
  '5m': 55 * 86400,
  '15m': 55 * 86400,
  '30m': 55 * 86400,
  '60m': 700 * 86400,
  '1d': 730 * 86400,
};

const BASE_SECONDS: Record<GranularityPlan['baseInterval'], number> = {
  '1m': 60,
  '2m': 120,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '60m': 3600,
  '1d': 86400,
};

const PLANS: Record<number, GranularityPlan> = {
  60: { gSec: 60, baseInterval: '1m', factor: 1, range: '7d' },
  120: { gSec: 120, baseInterval: '2m', factor: 1, range: '1mo' },
  180: { gSec: 180, baseInterval: '1m', factor: 3, range: '7d' },
  300: { gSec: 300, baseInterval: '5m', factor: 1, range: '1mo' },
  600: { gSec: 600, baseInterval: '5m', factor: 2, range: '1mo' },
  900: { gSec: 900, baseInterval: '15m', factor: 1, range: '1mo' },
  1800: { gSec: 1800, baseInterval: '30m', factor: 1, range: '3mo' },
  3600: { gSec: 3600, baseInterval: '60m', factor: 1, range: '1y' },
  7200: { gSec: 7200, baseInterval: '60m', factor: 2, range: '1y' },
  14400: { gSec: 14400, baseInterval: '60m', factor: 4, range: '1y' },
  28800: { gSec: 28800, baseInterval: '60m', factor: 8, range: '1y' },
  86400: { gSec: 86400, baseInterval: '1d', factor: 1, range: '2y' },
};

/** Plan de téléchargement pour une granularité applicative (null si inconnue). */
export function planFor(granularitySec: number): GranularityPlan | null {
  return PLANS[granularitySec] ?? null;
}

// ─── Agrégation des bougies natives → granularité cible ───

/** Agrège des bougies natives en seaux de `gSec` secondes (données réelles). */
export function aggregateCandles(candles: ChartCandle[], gSec: number): ChartCandle[] {
  if (gSec <= 0) return candles;
  const out: ChartCandle[] = [];
  let bucket: ChartCandle | null = null;
  let bucketStart = -1;
  for (const c of candles) {
    const start = Math.floor(c.time / gSec) * gSec;
    if (!bucket || start !== bucketStart) {
      if (bucket) out.push(bucket);
      bucketStart = start;
      bucket = { time: start, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
    } else {
      bucket.high = Math.max(bucket.high, c.high);
      bucket.low = Math.min(bucket.low, c.low);
      bucket.close = c.close;
      if (c.volume !== undefined) {
        bucket.volume = (bucket.volume ?? 0) + c.volume;
      }
    }
  }
  if (bucket) out.push(bucket);
  return out;
}

// ─── Parsing de la réponse /v8/finance/chart ───

/** Extrait les bougies d'une réponse Yahoo (valeurs nulles écartées). */
export function parseYahooChart(json: unknown): ChartCandle[] {
  const root = json as {
    chart?: {
      error?: { description?: string } | null;
      result?: Array<{
        timestamp?: number[];
        indicators?: { quote?: Array<{ open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[]; volume?: (number | null)[] }> };
      }> | null;
    };
  };
  if (root.chart?.error) {
    throw new Error(root.chart.error.description || 'Erreur Yahoo Finance');
  }
  const result = root.chart?.result?.[0];
  const ts = result?.timestamp;
  const q = result?.indicators?.quote?.[0];
  if (!result || !ts || !q) throw new Error('Réponse Yahoo Finance invalide');

  const candles: ChartCandle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i];
    const h = q.high?.[i];
    const l = q.low?.[i];
    const c = q.close?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    const vol = q.volume?.[i];
    candles.push({
      time: ts[i],
      open: o,
      high: h,
      low: l,
      close: c,
      ...(Number.isFinite(vol) ? { volume: vol as number } : {}),
    });
  }
  return candles;
}

// ─── Téléchargement (serveur uniquement) avec cache et repli d'hôte ───

const YAHOO_HOSTS = ['query1', 'query2'];
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

interface CacheEntry {
  at: number;
  candles: ChartCandle[];
}

const g = globalThis as unknown as { __marketYahooCache?: Map<string, CacheEntry> };
g.__marketYahooCache ??= new Map();

function cacheTtlSec(plan: GranularityPlan, hasEnd: boolean): number {
  if (hasEnd) return 600; // pages paginées : immuables
  switch (plan.baseInterval) {
    case '1m':
    case '2m':
      return 15;
    case '5m':
    case '15m':
    case '30m':
      return 60;
    case '60m':
      return 120;
    case '1d':
      return 300;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Bougies réelles Yahoo pour une granularité applicative : `count` bougies
 * les plus récentes (ou strictement antérieures à `end`, epoch secondes).
 * Jette une Error explicite (429/5xx/actif inconnu) si les données sont
 * indisponibles.
 */
export async function fetchYahooCandles(
  ySymbol: string,
  granularitySec: number,
  count: number,
  end?: number
): Promise<ChartCandle[]> {
  const plan = planFor(granularitySec);
  if (!plan) throw new Error(`Granularité non supportée par la source Marchés publics : ${granularitySec}s`);
  const wanted = Math.min(Math.max(1, Math.floor(count)), 1000);

  // Cache mémoire (une entrée par actif/intervalle/curseur).
  const cacheKey = `${ySymbol}|${plan.baseInterval}|${end ?? 'L'}`;
  const cache = g.__marketYahooCache!;
  const ttlMs = cacheTtlSec(plan, end !== undefined) * 1000;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < ttlMs) {
    return sliceCandles(hit.candles, plan, wanted);
  }

  const params = new URLSearchParams({
    interval: plan.baseInterval,
    includePrePost: 'false',
  });
  if (end !== undefined) {
    // Pagination : fenêtre rétrograde plafonnée par les limites Yahoo.
    const windowSec = Math.min(wanted * BASE_SECONDS[plan.baseInterval] * plan.factor * 1.35, MAX_WINDOW_SEC[plan.baseInterval]);
    params.set('period1', String(Math.max(1, Math.floor(end - windowSec))));
    params.set('period2', String(Math.floor(end)));
  } else {
    params.set('range', plan.range);
  }

  let lastError = 'Yahoo Finance indisponible';
  for (const host of YAHOO_HOSTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySymbol)}?${params}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(12000),
        });
      } catch (e) {
        lastError = e instanceof Error ? e.message : 'Réseau indisponible';
        break; // hôte injoignable → hôte suivant
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = `Yahoo Finance : HTTP ${res.status}`;
        await sleep(400);
        continue; // nouvelle tentative sur le même hôte
      }
      if (!res.ok) {
        throw new Error(`Yahoo Finance : HTTP ${res.status} pour ${ySymbol}`);
      }
      const json = (await res.json().catch(() => null)) as unknown;
      const candles = parseYahooChart(json);
      cache.set(cacheKey, { at: Date.now(), candles });
      if (cache.size > 256) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      return sliceCandles(candles, plan, wanted);
    }
  }
  throw new Error(lastError);
}

/** Agrège si nécessaire puis rend les `count` bougies les plus récentes. */
function sliceCandles(candles: ChartCandle[], plan: GranularityPlan, count: number): ChartCandle[] {
  const aggregated = plan.factor > 1 ? aggregateCandles(candles, plan.gSec) : candles;
  return aggregated.slice(-count);
}
