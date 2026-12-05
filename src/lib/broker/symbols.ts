// ═════════════════════════════════════════════════════════════
// Symboles Deriv : noms d'affichage + normalisation pour le journal.
// ═════════════════════════════════════════════════════════════

/** Noms d'affichage par défaut pour les symboles Deriv les plus courants. */
const DISPLAY_MAP: Record<string, string> = {
  // Forex
  frxXAUUSD: 'XAUUSD',
  frxXAGUSD: 'XAGUSD',
  frxEURUSD: 'EURUSD',
  frxGBPUSD: 'GBPUSD',
  frxUSDJPY: 'USDJPY',
  frxUSDCHF: 'USDCHF',
  frxAUDUSD: 'AUDUSD',
  frxNZDUSD: 'NZDUSD',
  frxUSDCAD: 'USDCAD',
  frxEURGBP: 'EURGBP',
  frxEURJPY: 'EURJPY',
  frxAUDCAD: 'AUDCAD',
  // Crypto
  cryBTCUSD: 'BTCUSD',
  cryETHUSD: 'ETHUSD',
  cryXRPUSD: 'XRPUSD',
  cryLTCUSD: 'LTCUSD',
  cryBCHUSD: 'BCHUSD',
  cryDOGEUSD: 'DOGEUSD',
  crySOLUSD: 'SOLUSD',
  cryADAUSD: 'ADAUSD',
  cryDOTUSD: 'DOTUSD',
  cryLINKUSD: 'LINKUSD',
  // Indices synthétiques
  R_10: 'Volatility 10',
  R_25: 'Volatility 25',
  R_50: 'Volatility 50',
  R_75: 'Volatility 75',
  R_100: 'Volatility 100',
  '1HZ10V': 'Volatility 10 (1s)',
  '1HZ25V': 'Volatility 25 (1s)',
  '1HZ50V': 'Volatility 50 (1s)',
  '1HZ75V': 'Volatility 75 (1s)',
  '1HZ100V': 'Volatility 100 (1s)',
  BOOM300N: 'Boom 300 Index',
  BOOM500: 'Boom 500 Index',
  BOOM1000: 'Boom 1000 Index',
  CRASH300N: 'Crash 300 Index',
  CRASH500: 'Crash 500 Index',
  CRASH1000: 'Crash 1000 Index',
  STEP_IDX: 'Step Index',
  JD10: 'Jump 10',
  JD25: 'Jump 25',
  JD50: 'Jump 50',
  JD75: 'Jump 75',
  JD100: 'Jump 100',
};

/** Nom d'affichage lisible pour un symbole Deriv. */
export function displayNameFor(symbol: string, fallback?: string): string {
  if (DISPLAY_MAP[symbol]) return DISPLAY_MAP[symbol];
  if (fallback) return fallback;
  // frxXAUUSD → XAUUSD, cryBTCUSD → BTCUSD, 1HZ100V → VOL100(1s)…
  return normalizePair(symbol);
}

/** Normalise un symbole Deriv en paire "journal" (frxXAUUSD → XAUUSD). */
export function normalizePair(symbol: string): string {
  if (symbol.startsWith('frx')) return symbol.slice(3);
  if (symbol.startsWith('cry')) return symbol.slice(3);
  if (symbol.startsWith('1HZ') && symbol.endsWith('V')) {
    return `VOL${symbol.slice(3, -1)}(1s)`;
  }
  if (symbol.startsWith('R_')) return `VOL${symbol.slice(2)}`;
  if (symbol.startsWith('BOOM') || symbol.startsWith('CRASH')) {
    const num = symbol.replace(/[A-Z]+/, '');
    const kind = symbol.startsWith('BOOM') ? 'Boom' : 'Crash';
    return `${kind} ${num}`;
  }
  return symbol;
}

/** Liste des marchés Deriv affichés dans la watchlist (Phase 1). */
export const DERIV_MARKETS_SHOWN = ['forex', 'cryptocurrency', 'synthetic_index'];

/**
 * Symboles TradingView utiles pour la charte "analyse" (Phase 2) pour les
 * actifs non couverts par l'API Deriv DTrader (ex: NASDAQ / US tech, pétrole…).
 */
export const TRADINGVIEW_FALLBACK_SYMBOLS: Record<string, string> = {
  NAS100: 'NASDAQ 100',
  US30: 'Dow Jones 30',
  SPX500: 'S&P 500',
  DE40: 'DAX 40',
  USOIL: 'WTI Crude Oil',
};

/** Granularités de bougies acceptées par l'API Deriv (en secondes). */
export const DERIV_GRANULARITIES = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];

// ═════════════════════════════════════════════════════════════
// Phase 2 — Charte d'analyse : correspondance Deriv ↔ TradingView
// ═════════════════════════════════════════════════════════════

/** Symboles TradingView officiels pour les actifs Deriv / favoris courants. */
const TRADINGVIEW_SYMBOL_MAP: Record<string, string> = {
  // Forex Deriv (frx*)
  frxXAUUSD: 'OANDA:XAUUSD',
  frxXAGUSD: 'OANDA:XAGUSD',
  frxEURUSD: 'OANDA:EURUSD',
  frxGBPUSD: 'OANDA:GBPUSD',
  frxUSDJPY: 'OANDA:USDJPY',
  frxUSDCHF: 'OANDA:USDCHF',
  frxAUDUSD: 'OANDA:AUDUSD',
  frxNZDUSD: 'OANDA:NZDUSD',
  frxUSDCAD: 'OANDA:USDCAD',
  frxEURGBP: 'OANDA:EURGBP',
  frxEURJPY: 'OANDA:EURJPY',
  frxAUDCAD: 'OANDA:AUDCAD',
  // Crypto Deriv (cry*)
  cryBTCUSD: 'BITSTAMP:BTCUSD',
  cryETHUSD: 'BITSTAMP:ETHUSD',
  cryXRPUSD: 'BITSTAMP:XRPUSD',
  cryLTCUSD: 'BITSTAMP:LTCUSD',
  cryBCHUSD: 'BITSTAMP:BCHUSD',
  cryDOGEUSD: 'COINBASE:DOGEUSD',
  crySOLUSD: 'COINBASE:SOLUSD',
  cryADAUSD: 'BITSTAMP:ADAUSD',
  cryDOTUSD: 'BITSTAMP:DOTUSD',
  cryLINKUSD: 'BITSTAMP:LINKUSD',
  // Indices & matières premières (favoris TradingView) — symboles
  // CAPITALCOM : données CFD libres, cohérentes avec les cotations broker.
  NAS100: 'CAPITALCOM:US100',
  US100: 'CAPITALCOM:US100',
  USTEC: 'CAPITALCOM:US100',
  NDX: 'CAPITALCOM:US100',
  US30: 'CAPITALCOM:US30',
  DJI: 'CAPITALCOM:US30',
  SPX500: 'CAPITALCOM:US500',
  US500: 'CAPITALCOM:US500',
  SPX: 'CAPITALCOM:US500',
  DE40: 'CAPITALCOM:DE40',
  DAX: 'CAPITALCOM:DE40',
  GER40: 'CAPITALCOM:DE40',
  UK100: 'CAPITALCOM:UK100',
  JPN225: 'CAPITALCOM:J225',
  USOIL: 'CAPITALCOM:USOIL',
  WTI: 'CAPITALCOM:USOIL',
};

/**
 * Retourne le symbole TradingView correspondant, ou null si l'actif
 * (ex: indices synthétiques R_10, Boom/Crash) n'existe pas sur TradingView.
 * Un symbole déjà préfixé d'une place ("OANDA:XAUUSD") est utilisé tel quel.
 */
export function tradingviewSymbolFor(symbol: string): string | null {
  if (TRADINGVIEW_SYMBOL_MAP[symbol]) return TRADINGVIEW_SYMBOL_MAP[symbol];
  if (symbol.includes(':')) return symbol;
  return null;
}

/** Options d'unité de temps partagées par les deux chartes. */
export const TF_OPTIONS: Array<{ value: number; label: string; tvInterval: string }> = [
  { value: 60, label: 'M1', tvInterval: '1' },
  { value: 300, label: 'M5', tvInterval: '5' },
  { value: 900, label: 'M15', tvInterval: '15' },
  { value: 1800, label: 'M30', tvInterval: '30' },
  { value: 3600, label: 'H1', tvInterval: '60' },
  { value: 14400, label: 'H4', tvInterval: '240' },
  { value: 86400, label: 'D1', tvInterval: 'D' },
];

/** Libellé court d'une granularité (secondes) → M5, H1, D1… */
export function tfLabelFor(granularity: number): string {
  const found = TF_OPTIONS.find((tf) => tf.value === granularity);
  return found ? found.label : `M${Math.round(granularity / 60)}`;
}

/** Catégorie visuelle d'un actif (pastille de couleur dans la watchlist). */
export function marketKindOf(symbol: string, source?: string): 'forex' | 'crypto' | 'synthetic' | 'tv' {
  if (source === 'TRADINGVIEW' || symbol.includes(':')) return 'tv';
  if (symbol.startsWith('cry')) return 'crypto';
  if (
    symbol.startsWith('R_') || symbol.startsWith('1HZ') || symbol.startsWith('BOOM') ||
    symbol.startsWith('CRASH') || symbol.startsWith('JD') || symbol === 'STEP_IDX'
  ) {
    return 'synthetic';
  }
  return 'forex';
}

/**
 * Actifs TradingView proposés même sans compte Deriv (indices US/EU, pétrole…).
 * Utilisés par la route instruments publique et l'ajout de favoris.
 */
export const TRADINGVIEW_INSTRUMENTS: Array<{ symbol: string; displayName: string }> = [
  { symbol: 'NAS100', displayName: 'NASDAQ 100' },
  { symbol: 'US30', displayName: 'Dow Jones 30' },
  { symbol: 'SPX500', displayName: 'S&P 500' },
  { symbol: 'DE40', displayName: 'DAX 40' },
  { symbol: 'UK100', displayName: 'FTSE 100' },
  { symbol: 'JPN225', displayName: 'Nikkei 225' },
  { symbol: 'USOIL', displayName: 'WTI Crude Oil' },
];
