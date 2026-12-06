// ═════════════════════════════════════════════════════════════
// DONCIEL — source « Marchés publics » (multi-fournisseurs).
// Cours réels, sans compte :
// - Binance (miroir public data-api.binance.vision, non géo-bloqué)
//   → crypto + or (PAXG, token adossé à 1 oz d'or) + EURUSD/GBPUSD/
//   AUDUSD (marchés réels vs USDT ≈ USD). Éprouvé depuis l'egress
//   datacenter, contrairement à Yahoo Finance (429 systématique).
// - Twelve Data (optionnel) : si TWELVE_DATA_API_KEY est défini dans
//   l'environnement (clé gratuite twelvedata.com) → forex exact,
//   or/argent, à toutes les unités de temps natives.
// - Yahoo Finance (dernier recours, session durcie A3) pour les
//   actifs non couverts par les deux précédents (indices, argent…).
// Ordre par actif : Binance → Twelve Data → Yahoo. Servie par la
// route /api/market/candles ; base prête pour un futur chart intégré.
// ═════════════════════════════════════════════════════════════

/** Bougie OHLC (epoch secondes UTC) — type partagé des sources de marché. */
export interface ChartCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

// ─── Table des actifs applicatifs → fournisseurs ─────────────

export interface MarketEntry {
  /** Symbole Binance (miroir public) si couvert. */
  binance?: string;
  /** Symbole Yahoo si couvert. */
  yahoo?: string;
  /** Symbole Twelve Data si couvert. */
  twelve?: string;
  /** Mention d'affichage quand le prix provient d'un marché substitut réaliste. */
  via?: string;
}

export const MARKET_MAP: Record<string, MarketEntry> = {
  // Forex / métaux (codes Deriv frx*)
  frxXAUUSD: { binance: 'PAXGUSDT', yahoo: 'XAUUSD=X', twelve: 'XAU/USD', via: 'or réel via PAXG (Binance)' },
  frxXAGUSD: { yahoo: 'XAGUSD=X', twelve: 'XAG/USD' },
  frxEURUSD: { binance: 'EURUSDT', yahoo: 'EURUSD=X', twelve: 'EUR/USD', via: 'EUR/USDT (Binance)' },
  frxGBPUSD: { binance: 'GBPUSDT', yahoo: 'GBPUSD=X', twelve: 'GBP/USD', via: 'GBP/USDT (Binance)' },
  frxAUDUSD: { binance: 'AUDUSDT', yahoo: 'AUDUSD=X', twelve: 'AUD/USD', via: 'AUD/USDT (Binance)' },
  frxUSDJPY: { yahoo: 'USDJPY=X', twelve: 'USD/JPY' },
  frxUSDCHF: { yahoo: 'USDCHF=X', twelve: 'USD/CHF' },
  frxNZDUSD: { yahoo: 'NZDUSD=X', twelve: 'NZD/USD' },
  frxUSDCAD: { yahoo: 'USDCAD=X', twelve: 'USD/CAD' },
  frxEURGBP: { yahoo: 'EURGBP=X', twelve: 'EUR/GBP' },
  frxEURJPY: { yahoo: 'EURJPY=X', twelve: 'EUR/JPY' },
  frxAUDCAD: { yahoo: 'AUDCAD=X', twelve: 'AUD/CAD' },
  // Crypto (codes Deriv cry*) → paires Binance natives
  cryBTCUSD: { binance: 'BTCUSDT', twelve: 'BTC/USD' },
  cryETHUSD: { binance: 'ETHUSDT', twelve: 'ETH/USD' },
  cryXRPUSD: { binance: 'XRPUSDT', twelve: 'XRP/USD' },
  cryLTCUSD: { binance: 'LTCUSDT', twelve: 'LTC/USD' },
  cryBCHUSD: { binance: 'BCHUSDT', twelve: 'BCH/USD' },
  cryDOGEUSD: { binance: 'DOGEUSDT', twelve: 'DOGE/USD' },
  crySOLUSD: { binance: 'SOLUSDT', twelve: 'SOL/USD' },
  cryADAUSD: { binance: 'ADAUSDT', twelve: 'ADA/USD' },
  cryDOTUSD: { binance: 'DOTUSDT', twelve: 'DOT/USD' },
  cryLINKUSD: { binance: 'LINKUSDT', twelve: 'LINK/USD' },
  // Indices & matières premières (codes TradingView du repli instruments)
  NAS100: { yahoo: '^NDX' },
  US30: { yahoo: '^DJI' },
  SPX500: { yahoo: '^GSPC' },
  DE40: { yahoo: '^GDAXI' },
  UK100: { yahoo: '^FTSE' },
  JPN225: { yahoo: '^N225' },
  USOIL: { yahoo: 'CL=F' },
};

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

/** Actif couvert par au moins une source serveur ? */
export function isCoveredInstrument(symbol: string): boolean {
  const s = symbol.trim();
  if (!s) return false;
  if (MARKET_MAP[s]) return true;
  // Codes déjà Yahoo (XAUUSD=X, BTC-USD, ^DJI…) : passage direct.
  return /[=^-]/.test(s);
}

function entryFor(symbol: string): MarketEntry {
  const s = symbol.trim();
  return MARKET_MAP[s] ?? { yahoo: s };
}

// ─── Agrégation des bougies natives → granularité cible ──────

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

// ─── Cache mémoire partagé ───────────────────────────────────

interface CacheEntry {
  at: number;
  candles: ChartCandle[];
}

const g = globalThis as unknown as { __marketPublicCache?: Map<string, CacheEntry> };
g.__marketPublicCache ??= new Map();

function cacheGet(key: string, ttlMs: number): ChartCandle[] | null {
  const hit = g.__marketPublicCache!.get(key);
  return hit && Date.now() - hit.at < ttlMs ? hit.candles : null;
}

function cachePut(key: string, candles: ChartCandle[]): void {
  g.__marketPublicCache!.set(key, { at: Date.now(), candles });
  if (g.__marketPublicCache!.size > 256) {
    const oldest = g.__marketPublicCache!.keys().next().value;
    if (oldest !== undefined) g.__marketPublicCache!.delete(oldest);
  }
}

function ttlMsFor(baseIntervalSec: number, hasEnd: boolean): number {
  if (hasEnd) return 600_000; // pages paginées : immuables
  if (baseIntervalSec <= 120) return 15_000;
  if (baseIntervalSec <= 1800) return 60_000;
  if (baseIntervalSec <= 3600) return 120_000;
  return 300_000;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Agrège si nécessaire puis rend les `count` bougies les plus récentes. */
function sliceCandles(candles: ChartCandle[], gSec: number, factor: number, count: number): ChartCandle[] {
  return (factor > 1 ? aggregateCandles(candles, gSec) : candles).slice(-count);
}

// ─── Fournisseur 1 : Binance (miroir public non géo-bloqué) ──

const BINANCE_HOSTS = ['data-api.binance.vision', 'api.binance.com'];

export interface ProviderPlan {
  baseInterval: string;
  baseIntervalSec: number;
  factor: number;
}

/** Plan d'intervalle Binance (1m,3m,5m,15m,30m,1h,2h,4h,8h,1d natifs). */
export function binancePlan(granularitySec: number): ProviderPlan | null {
  switch (granularitySec) {
    case 60: return { baseInterval: '1m', baseIntervalSec: 60, factor: 1 };
    case 120: return { baseInterval: '1m', baseIntervalSec: 60, factor: 2 };
    case 180: return { baseInterval: '3m', baseIntervalSec: 180, factor: 1 };
    case 300: return { baseInterval: '5m', baseIntervalSec: 300, factor: 1 };
    case 600: return { baseInterval: '5m', baseIntervalSec: 300, factor: 2 };
    case 900: return { baseInterval: '15m', baseIntervalSec: 900, factor: 1 };
    case 1800: return { baseInterval: '30m', baseIntervalSec: 1800, factor: 1 };
    case 3600: return { baseInterval: '1h', baseIntervalSec: 3600, factor: 1 };
    case 7200: return { baseInterval: '2h', baseIntervalSec: 7200, factor: 1 };
    case 14400: return { baseInterval: '4h', baseIntervalSec: 14400, factor: 1 };
    case 28800: return { baseInterval: '8h', baseIntervalSec: 28800, factor: 1 };
    case 86400: return { baseInterval: '1d', baseIntervalSec: 86400, factor: 1 };
    default: return null;
  }
}

/** Extrait les bougies d'une réponse /api/v3/klines (tableaux bruts). */
export function parseBinanceKlines(json: unknown): ChartCandle[] {
  if (!Array.isArray(json)) throw new Error('Réponse Binance invalide');
  return json
    .filter((k) => Array.isArray(k) && k.length >= 6)
    .map((k) => {
      const row = k as Array<string | number>;
      return {
        time: Math.floor(Number(row[0]) / 1000),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[5]),
      } satisfies ChartCandle;
    })
    .filter((c) => Number.isFinite(c.close) && Number.isFinite(c.open));
}

async function fetchBinanceCandles(
  symbol: string,
  granularitySec: number,
  count: number,
  end?: number
): Promise<ChartCandle[]> {
  const plan = binancePlan(granularitySec);
  if (!plan) throw new Error(`Granularité non supportée par Binance : ${granularitySec}s`);
  const cacheKey = `bn|${symbol}|${plan.baseInterval}|${end ?? 'L'}`;
  const cached = cacheGet(cacheKey, ttlMsFor(plan.baseIntervalSec, end !== undefined));
  if (cached) return sliceCandles(cached, granularitySec, plan.factor, count);

  const params = new URLSearchParams({
    symbol,
    interval: plan.baseInterval,
    limit: String(Math.min(Math.ceil(count * plan.factor * 1.3) + 2, 1000)),
  });
  if (end !== undefined) params.set('endTime', String(Math.floor(end) * 1000));

  let lastError = 'Binance indisponible';
  for (const host of BINANCE_HOSTS) {
    try {
      const res = await fetch(`https://${host}/api/v3/klines?${params}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        lastError = `Binance : HTTP ${res.status}`;
        continue; // hôte suivant
      }
      const json = (await res.json().catch(() => null)) as unknown;
      const candles = parseBinanceKlines(json);
      cachePut(cacheKey, candles);
      return sliceCandles(candles, granularitySec, plan.factor, count);
    } catch (e) {
      lastError = e instanceof Error ? e.message : 'Réseau indisponible';
    }
  }
  throw new Error(lastError);
}

// ─── Fournisseur 2 : Twelve Data (clé gratuite optionnelle) ──

const TWELVE_INTERVALS: Record<number, string> = {
  60: '1min',
  120: '2min',
  180: '3min',
  300: '5min',
  600: '10min',
  900: '15min',
  1800: '30min',
  3600: '1h',
  7200: '2h',
  14400: '4h',
  28800: '8h',
  86400: '1day',
};

function twelveApiKey(): string | undefined {
  const key = process.env.TWELVE_DATA_API_KEY;
  return key && key.length >= 10 ? key : undefined;
}

/** Extrait les bougies d'une réponse time_series (valeurs décroissantes). */
export function parseTwelveSeries(json: unknown): ChartCandle[] {
  const root = json as {
    status?: string;
    message?: string;
    values?: Array<{ datetime?: string; open?: string; high?: string; low?: string; close?: string; volume?: string }>;
  };
  if (root.status === 'error' || !Array.isArray(root.values)) {
    throw new Error(root.message || 'Réponse Twelve Data invalide');
  }
  const out: ChartCandle[] = [];
  for (const v of root.values) {
    if (!v.datetime || v.open == null || v.high == null || v.low == null || v.close == null) continue;
    const time = Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000;
    const o = Number(v.open);
    const h = Number(v.high);
    const l = Number(v.low);
    const c = Number(v.close);
    if (!Number.isFinite(time) || !Number.isFinite(c) || !Number.isFinite(o)) continue;
    const vol = v.volume !== undefined ? Number(v.volume) : NaN;
    out.push({ time, open: o, high: h, low: l, close: c, ...(Number.isFinite(vol) ? { volume: vol } : {}) });
  }
  return out.reverse(); // Twelve Data renvoie du plus récent au plus ancien
}

async function fetchTwelveCandles(
  symbol: string,
  granularitySec: number,
  count: number,
  end?: number
): Promise<ChartCandle[]> {
  const apiKey = twelveApiKey();
  if (!apiKey) throw new Error('TWELVE_DATA_API_KEY non définie');
  const interval = TWELVE_INTERVALS[granularitySec];
  if (!interval) throw new Error(`Granularité non supportée par Twelve Data : ${granularitySec}s`);
  const cacheKey = `td|${symbol}|${interval}|${end ?? 'L'}`;
  const cached = cacheGet(cacheKey, ttlMsFor(3600, end !== undefined));
  if (cached) return cached.slice(-count);

  const params = new URLSearchParams({
    symbol,
    interval,
    outputsize: String(Math.min(count, 5000)),
    timezone: 'UTC',
    apikey: apiKey,
  });
  if (end !== undefined) {
    // Curseur rétrograde : fin de fenêtre = `end` (format Twelve Data UTC).
    params.set('end', new Date(Math.floor(end) * 1000).toISOString().slice(0, 19).replace('T', ' '));
  }
  const res = await fetch(`https://api.twelvedata.com/time_series?${params}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`Twelve Data : HTTP ${res.status}`);
  const json = (await res.json().catch(() => null)) as unknown;
  const candles = parseTwelveSeries(json);
  cachePut(cacheKey, candles);
  return candles.slice(-count);
}

// ─── Fournisseur 3 : Yahoo Finance (dernier recours, durci) ──

const YAHOO_HOSTS = ['query1', 'query2'];
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const YAHOO_PLAN: Record<number, { baseInterval: '1m' | '2m' | '5m' | '15m' | '30m' | '60m' | '1d'; factor: number; range: string }> = {
  60: { baseInterval: '1m', factor: 1, range: '7d' },
  120: { baseInterval: '2m', factor: 1, range: '1mo' },
  180: { baseInterval: '1m', factor: 3, range: '7d' },
  300: { baseInterval: '5m', factor: 1, range: '1mo' },
  600: { baseInterval: '5m', factor: 2, range: '1mo' },
  900: { baseInterval: '15m', factor: 1, range: '1mo' },
  1800: { baseInterval: '30m', factor: 1, range: '3mo' },
  3600: { baseInterval: '60m', factor: 1, range: '1y' },
  7200: { baseInterval: '60m', factor: 2, range: '1y' },
  14400: { baseInterval: '60m', factor: 4, range: '1y' },
  28800: { baseInterval: '60m', factor: 8, range: '1y' },
  86400: { baseInterval: '1d', factor: 1, range: '2y' },
};

const YAHOO_WINDOW_SEC: Record<string, number> = {
  '1m': 6 * 86400,
  '2m': 30 * 86400,
  '5m': 55 * 86400,
  '15m': 55 * 86400,
  '30m': 55 * 86400,
  '60m': 700 * 86400,
  '1d': 730 * 86400,
};

const YAHOO_BASE_SEC: Record<string, number> = {
  '1m': 60,
  '2m': 120,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '60m': 3600,
  '1d': 86400,
};

/** Extrait les bougies d'une réponse /v8/finance/chart (valeurs nulles écartées). */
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

// Session Yahoo : cookie A3 posé par fc.yahoo.com (le 404 est normal),
// partagé par instance serveur, renouvelé quand il vieillit.
let yahooCookie: { value: string; at: number } | null = null;

async function getYahooCookie(force?: boolean): Promise<string | undefined> {
  if (!force && yahooCookie && Date.now() - yahooCookie.at < 50 * 60 * 1000) {
    return yahooCookie.value;
  }
  try {
    const res = await fetch('https://fc.yahoo.com', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      // Ne conserver que le premier couple nom=valeur (A3=…).
      const pair = setCookie.split(';')[0]?.trim();
      if (pair) {
        yahooCookie = { value: pair, at: Date.now() };
        return yahooCookie.value;
      }
    }
  } catch { /* session optionnelle : on tente sans cookie */ }
  return yahooCookie?.value;
}

async function fetchYahooCandles(
  symbol: string,
  granularitySec: number,
  count: number,
  end?: number
): Promise<ChartCandle[]> {
  const plan = YAHOO_PLAN[granularitySec];
  if (!plan) throw new Error(`Granularité non supportée par Yahoo : ${granularitySec}s`);
  const cacheKey = `yh|${symbol}|${plan.baseInterval}|${end ?? 'L'}`;
  const cached = cacheGet(cacheKey, ttlMsFor(YAHOO_BASE_SEC[plan.baseInterval], end !== undefined));
  if (cached) return sliceCandles(cached, granularitySec, plan.factor, count);

  const params = new URLSearchParams({ interval: plan.baseInterval, includePrePost: 'false' });
  if (end !== undefined) {
    const windowSec = Math.min(
      count * YAHOO_BASE_SEC[plan.baseInterval] * plan.factor * 1.35,
      YAHOO_WINDOW_SEC[plan.baseInterval]
    );
    params.set('period1', String(Math.max(1, Math.floor(end - windowSec))));
    params.set('period2', String(Math.floor(end)));
  } else {
    params.set('range', plan.range);
  }

  let lastError = 'Yahoo Finance indisponible';
  for (let round = 0; round < 2; round++) {
    const cookie = await getYahooCookie(round > 0);
    for (const host of YAHOO_HOSTS) {
      let res: Response;
      try {
        res = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
          signal: AbortSignal.timeout(12000),
        });
      } catch (e) {
        lastError = e instanceof Error ? e.message : 'Réseau indisponible';
        continue; // hôte suivant
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = `Yahoo Finance : HTTP ${res.status}`;
        await sleep(400);
        continue;
      }
      if (!res.ok) throw new Error(`Yahoo Finance : HTTP ${res.status} pour ${symbol}`);
      const json = (await res.json().catch(() => null)) as unknown;
      const candles = parseYahooChart(json);
      cachePut(cacheKey, candles);
      return sliceCandles(candles, granularitySec, plan.factor, count);
    }
  }
  throw new Error(lastError);
}

// ─── Orchestrateur : Binance → Twelve Data (si clé) → Yahoo ──

/**
 * Bougies réelles pour un actif applicatif : `count` bougies de la
 * granularité demandée (les plus récentes, ou strictement antérieures
 * à `end` — epoch secondes — pour la pagination rétrograde).
 * Essaie chaque fournisseur couvrant l'actif dans l'ordre et jette une
 * Error actionnable si aucun ne répond.
 */
export async function fetchPublicCandles(
  symbol: string,
  granularitySec: number,
  count: number,
  end?: number
): Promise<ChartCandle[]> {
  const wanted = Math.min(Math.max(1, Math.floor(count)), 1000);
  const entry = entryFor(symbol);
  const errors: string[] = [];

  if (entry.binance) {
    try {
      return await fetchBinanceCandles(entry.binance, granularitySec, wanted, end);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Binance : erreur');
    }
  }
  if (entry.twelve && twelveApiKey()) {
    try {
      return await fetchTwelveCandles(entry.twelve, granularitySec, wanted, end);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Twelve Data : erreur');
    }
  }
  if (entry.yahoo) {
    try {
      return await fetchYahooCandles(entry.yahoo, granularitySec, wanted, end);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Yahoo : erreur');
    }
  }

  if (errors.length === 0) {
    throw new Error(
      'Actif non couvert par la source Marchés publics (crypto, or via PAXG et EURUSD/GBPUSD/AUDUSD passent par Binance ; sinon définissez TWELVE_DATA_API_KEY — clé gratuite twelvedata.com — dans les variables Vercel).'
    );
  }
  const hint = entry.twelve && !twelveApiKey()
    ? ' Astuce : définissez TWELVE_DATA_API_KEY (clé gratuite sur twelvedata.com) dans les variables d\u2019environnement Vercel pour cet actif.'
    : '';
  throw new Error(`Marchés publics : ${errors.join(' ; ')}.${hint}`);
}
