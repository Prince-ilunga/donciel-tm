// Tests unitaires de la source « Marchés publics » (Yahoo Finance).
// Exécution : bun scripts/tests/test_market_data.ts
// Aucun réseau : mapping, plans d'intervalle, agrégation et parsing
// sont validés sur des données synthétiques ; l'egress réel est
// vérifié par le déploiement (preview puis production).
import {
  YAHOO_SYMBOL_MAP,
  PUBLIC_INSTRUMENTS,
  aggregateCandles,
  parseYahooChart,
  planFor,
  yahooSymbolFor,
} from '../../src/lib/market/yahoo';
import { DERIV_GRANULARITIES } from '../../src/lib/broker/symbols';
import type { ChartCandle } from '../../src/lib/chart/types';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

// ─── A. Mapping des symboles ─────────────────────────────────
console.log('\n── A. Mapping des symboles ──');
check('A1 or Deriv → Yahoo', yahooSymbolFor('frxXAUUSD') === 'XAUUSD=X');
check('A2 crypto Deriv → Yahoo', yahooSymbolFor('cryBTCUSD') === 'BTC-USD');
check('A3 indice TradingView → Yahoo', yahooSymbolFor('NAS100') === '^NDX' && yahooSymbolFor('USOIL') === 'CL=F');
check('A4 code Yahoo déjà prêt → tel quel', yahooSymbolFor('XAUUSD=X') === 'XAUUSD=X' && yahooSymbolFor('BTC-USD') === 'BTC-USD' && yahooSymbolFor('^DJI') === '^DJI');
check('A5 synthétiques Deriv non couverts', yahooSymbolFor('R_25') === null && yahooSymbolFor('1HZ100V') === null && yahooSymbolFor('BOOM500') === null);
check('A6 code inconnu → null', yahooSymbolFor('frxINCONNU') === null && yahooSymbolFor('') === null);
check('A7 table couvre tous les actifs publics', PUBLIC_INSTRUMENTS.every((p) => YAHOO_SYMBOL_MAP[p.symbol] !== undefined));

// ─── B. Plans d'intervalle (toutes les granularités de la charte) ───
console.log('\n── B. Plans d\u2019intervalle ──');
check('B1 toutes les granularités Deriv ont un plan', DERIV_GRANULARITIES.every((g) => planFor(g) !== null));
check('B2 granularité inconnue → null', planFor(45) === null);
check('B3 natif 1m', planFor(60)?.baseInterval === '1m' && planFor(60)?.factor === 1);
check('B4 natif 2m', planFor(120)?.baseInterval === '2m' && planFor(120)?.factor === 1);
const p180 = planFor(180)!;
check('B5 3m = 1m × 3', p180.baseInterval === '1m' && p180.factor === 3);
const p600 = planFor(600)!;
check('B6 10m = 5m × 2', p600.baseInterval === '5m' && p600.factor === 2);
const p7200 = planFor(7200)!;
check('B7 2h = 60m × 2', p7200.baseInterval === '60m' && p7200.factor === 2);
const p14400 = planFor(14400)!;
check('B8 4h = 60m × 4', p14400.baseInterval === '60m' && p14400.factor === 4);
const p28800 = planFor(28800)!;
check('B9 8h = 60m × 8', p28800.baseInterval === '60m' && p28800.factor === 8);
check('B10 natif 1d', planFor(86400)?.baseInterval === '1d' && planFor(86400)?.factor === 1);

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

// ─── D. Parsing de la réponse Yahoo ──────────────────────────
console.log('\n── D. Parsing Yahoo ──');
const fixture = {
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
const parsed = parseYahooChart(fixture);
check('D1 bougies sans valeurs nulles', parsed.length === 3);
check('D2 champs mappés', parsed[0].time === 1000 && parsed[0].open === 10 && parsed[0].close === 11 && parsed[0].volume === 100);
let threw = false;
try { parseYahooChart({ chart: { error: { description: 'Symbol requis' }, result: null } }); } catch { threw = true; }
check('D3 erreur Yahoo → exception explicite', threw);
threw = false;
try { parseYahooChart({ chart: { result: null } }); } catch { threw = true; }
check('D4 réponse vide → exception', threw);

console.log(`\n═══ Résultat : ${pass} ✓ / ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
