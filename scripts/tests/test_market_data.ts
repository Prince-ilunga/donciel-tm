// Tests unitaires de la source « Marchés publics » (Binance/Twelve/Yahoo).
// Exécution : bun scripts/tests/test_market_data.ts
// Aucun réseau : mapping, plans d'intervalle, agrégation et parsing
// sont validés sur des données synthétiques ; l'egress réel est
// vérifié par le déploiement de production.
import {
  MARKET_MAP,
  PUBLIC_INSTRUMENTS,
  aggregateCandles,
  binancePlan,
  isCoveredInstrument,
  parseBinanceKlines,
  parseTwelveSeries,
  parseYahooChart,
} from '../../src/lib/market/publicData';
import type { ChartCandle } from '../../src/lib/market/publicData';
import { DERIV_GRANULARITIES } from '../../src/lib/broker/symbols';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

// ─── A. Mapping des actifs vers les fournisseurs ─────────────
console.log('\n── A. Mapping des actifs ──');
check('A1 or Deriv → Binance PAXG + Yahoo + Twelve', MARKET_MAP['frxXAUUSD']?.binance === 'PAXGUSDT' && MARKET_MAP['frxXAUUSD']?.yahoo === 'XAUUSD=X' && MARKET_MAP['frxXAUUSD']?.twelve === 'XAU/USD');
check('A2 crypto Deriv → paire Binance native', MARKET_MAP['cryBTCUSD']?.binance === 'BTCUSDT' && MARKET_MAP['cryETHUSD']?.binance === 'ETHUSDT');
check('A3 EURUSD couvert par Binance', MARKET_MAP['frxEURUSD']?.binance === 'EURUSDT');
check('A4 indices TradingView → Yahoo', MARKET_MAP['US30']?.yahoo === '^DJI' && MARKET_MAP['NAS100']?.yahoo === '^NDX' && MARKET_MAP['USOIL']?.yahoo === 'CL=F');
check('A5 forex sans proxy Binance → Yahoo/Twelve', MARKET_MAP['frxUSDJPY']?.binance === undefined && MARKET_MAP['frxUSDJPY']?.twelve === 'USD/JPY');
check('A6 code Yahoo déjà prêt → couvert en direct', isCoveredInstrument('XAUUSD=X') && isCoveredInstrument('BTC-USD') && isCoveredInstrument('^DJI'));
check('A7 synthétiques Deriv non couverts', !isCoveredInstrument('R_25') && !isCoveredInstrument('1HZ100V') && !isCoveredInstrument('BOOM500'));
check('A8 code inconnu → non couvert', !isCoveredInstrument('frxINCONNU') && !isCoveredInstrument(''));
check('A9 table couvre tous les actifs publics', PUBLIC_INSTRUMENTS.every((p) => MARKET_MAP[p.symbol] !== undefined));

// ─── B. Plans d'intervalle Binance (toutes les granularités) ──
console.log('\n── B. Plans d\u2019intervalle ──');
check('B1 toutes les granularités Deriv ont un plan Binance', DERIV_GRANULARITIES.every((g) => binancePlan(g) !== null));
check('B2 granularité inconnue → null', binancePlan(45) === null);
check('B3 natif 1m/3m/5m/15m/30m/1h/2h/4h/8h/1d sans agrégation',
  binancePlan(60)?.factor === 1 && binancePlan(180)?.factor === 1 && binancePlan(300)?.factor === 1 &&
  binancePlan(900)?.factor === 1 && binancePlan(1800)?.factor === 1 && binancePlan(3600)?.factor === 1 &&
  binancePlan(7200)?.factor === 1 && binancePlan(14400)?.factor === 1 && binancePlan(28800)?.factor === 1 &&
  binancePlan(86400)?.factor === 1);
const p120 = binancePlan(120)!;
check('B4 2m = 1m × 2 (pas d\u2019intervalle 2m chez Binance)', p120.baseInterval === '1m' && p120.factor === 2);
const p600 = binancePlan(600)!;
check('B5 10m = 5m × 2', p600.baseInterval === '5m' && p600.factor === 2);

// ─── C. Agrégation des bougies natives ───────────────────────
console.log('\n── C. Agrégation ──');
const mk = (time: number, o: number, h: number, l: number, c: number, v?: number): ChartCandle =>
  ({ time, open: o, high: h, low: l, close: c, ...(v !== undefined ? { volume: v } : {}) });
const oneMin = [
  mk(0, 10, 12, 9, 11, 100),
  mk(60, 11, 14, 10.5, 13, 200),
  mk(120, 13, 13.5, 8, 9, 50),
  mk(180, 9, 15, 9, 14, 300),
];
const agg3 = aggregateCandles(oneMin, 180);
check('C1 4 bougies 1m → 2 seaux de 3m', agg3.length === 2);
check('C2 OHLC du premier seau', agg3[0].open === 10 && agg3[0].high === 14 && agg3[0].low === 8 && agg3[0].close === 9);
check('C3 bornes temporelles alignées sur le seau', agg3[0].time === 0 && agg3[1].time === 180);
check('C4 volumes cumulés', agg3[0].volume === 350 && agg3[1].volume === 300);
check('C5 granularité cible conservée', aggregateCandles(oneMin, 60).length === 4);

// ─── D. Parsing des réponses fournisseurs ────────────────────
console.log('\n── D. Parsing fournisseurs ──');
const binFixture = [[1796558400000, '3758.09', '3760.37', '3756.77', '3758.51', '204.87', 1796561999999, '769927', 3613]];
const bn = parseBinanceKlines(binFixture);
check('D1 klines Binance → bougie', bn.length === 1 && bn[0].time === 1796558400 && bn[0].open === 3758.09 && bn[0].close === 3758.51 && bn[0].volume === 204.87);
let threw = false;
try { parseBinanceKlines({ unexpected: true }); } catch { threw = true; }
check('D2 réponse Binance inattendue → exception', threw);

const tdFixture = {
  status: 'ok',
  values: [
    { datetime: '2024-12-06 14:00:00', open: '3758.0', high: '3760.0', low: '3757.0', close: '3759.5', volume: '100' },
    { datetime: '2024-12-06 13:00:00', open: '3755.0', high: '3758.5', low: '3754.0', close: '3758.0', volume: '150' },
  ],
};
const td = parseTwelveSeries(tdFixture);
check('D3 time_series Twelve Data inversé (ascendant)', td.length === 2 && td[0].time === Date.parse('2024-12-06T13:00:00Z') / 1000 && td[1].close === 3759.5);
threw = false;
try { parseTwelveSeries({ status: 'error', message: 'limit exceeded' }); } catch (e) { threw = true; console.assert((e as Error).message === 'limit exceeded'); }
check('D4 erreur Twelve Data → exception explicite', threw);

const yhFixture = {
  chart: {
    result: [{
      timestamp: [1000, 1060, 1120, 1180],
      indicators: {
        quote: [{
          open: [10, 11, null, 13],
          high: [12, 14, 13.9, 14],
          low: [9, 10.5, 12, 9],
          close: [11, 13, 12.5, 14],
          volume: [100, 200, 150, 300],
        }],
      },
    }],
    error: null,
  },
};
const parsed = parseYahooChart(yhFixture);
check('D5 chart Yahoo sans valeurs nulles', parsed.length === 3);
check('D6 champs mappés', parsed[0].time === 1000 && parsed[0].open === 10 && parsed[0].close === 11 && parsed[0].volume === 100);
threw = false;
try { parseYahooChart({ chart: { error: { description: 'Symbol requis' }, result: null } }); } catch { threw = true; }
check('D7 erreur Yahoo → exception explicite', threw);

console.log(`\n═══ Résultat : ${pass} ✓ / ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
