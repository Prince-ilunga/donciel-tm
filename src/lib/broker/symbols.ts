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
