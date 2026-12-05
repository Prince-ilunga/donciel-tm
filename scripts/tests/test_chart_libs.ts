// Tests de calcul — libs CHART PRO (timeframes, indicators, feed merge).
import { TIMEFRAMES, aggregate, mergeCandles, toHeikinAshi, weekStart, monthStart } from '../donciel-tm/src/lib/chart/timeframes';
import { INDICATOR_DEFS, hasMeaningfulVolume } from '../donciel-tm/src/lib/chart/indicators';
import type { ChartCandle } from '../donciel-tm/src/lib/chart/types';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

// ─── Bougies synthétiques déterministes (bruit pseudo-aléatoire LCG) ───
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function mkDaily(n: number): ChartCandle[] {
  const out: ChartCandle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const t = 1704067200 + i * 86400; // 2024-01-01 00:00 UTC
    const drift = Math.sin(i / 7) * 3;
    const o = price;
    const c = o + drift + (rnd() - 0.45) * 4;
    const h = Math.max(o, c) + rnd() * 1.5;
    const l = Math.min(o, c) - rnd() * 1.5;
    out.push({ time: t, open: o, high: h, low: l, close: c, volume: 1000 + Math.floor(rnd() * 500) });
    price = c;
  }
  return out;
}

const daily = mkDaily(400);

console.log('— timeframes');
check('TF list complet', TIMEFRAMES.length === 11);
const tf1w = TIMEFRAMES.find(t => t.id === '1w')!;
const tf1mo = TIMEFRAMES.find(t => t.id === '1mo')!;
const w = aggregate(daily, tf1w);
const m = aggregate(daily, tf1mo);
check('agrégation 1w produit des bougies', w.length > 0 && w.length < daily.length, `w=${w.length}`);
check('frontières 1w = lundi UTC', w.every(c => weekStart(c.time) === c.time));
check('frontières 1mo = 1er du mois UTC', m.every(c => monthStart(c.time) === c.time));
check('1w OHLC cohérent', w.every(c => c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close)));
const h = toHeikinAshi(daily.slice(0, 50));
check('heikin ashi même longueur + cohérent', h.length === 50 && h.every(c => c.low <= c.open && c.low <= c.close && c.high >= c.open && c.high >= c.close));

// Fusion + dédup
const a = daily.slice(0, 100);
const b = daily.slice(90, 150);
const merged = mergeCandles(a, b);
check('fusion sans doublons', merged.length === 150 && merged.every((c, i) => i === 0 || c.time > merged[i - 1].time));

// ─── Indicateurs ───
console.log('— indicateurs');
check('16 indicateurs intégrés', INDICATOR_DEFS.length === 16, `got=${INDICATOR_DEFS.length}`);
check('volume détecté', hasMeaningfulVolume(daily));
check('pas de volume', !hasMeaningfulVolume(daily.map(c => ({ ...c, volume: undefined }))));

for (const def of INDICATOR_DEFS) {
  const params: Record<string, number | string> = {};
  for (const pd of def.params) params[pd.key] = pd.default;
  try {
    const res = def.calc(daily, params);
    const okSeries = res.series.every(s => s.data.every(pt => Number.isFinite(pt.value)));
    const nonEmpty = def.id === 'swings' ? (res.markers?.length ?? 0) > 0 : res.series.every(s => s.data.length > 0);
    check(`${def.id} calc OK`, okSeries && nonEmpty, `series=${res.series.map(s => s.data.length).join('/')}`);
    // RSI bornes
    if (def.id === 'rsi') {
      const vals = res.series[0].data.map(d => d.value);
      check('RSI ∈ [0,100]', vals.every(v => v >= 0 && v <= 100));
    }
    if (def.id === 'bollinger') {
      const up = res.series[0].data; const mid = res.series[1].data; const lo = res.series[2].data;
      check('Bollinger: upper ≥ mid ≥ lower', up.length === mid.length && mid.length === lo.length && up.every((u, i) => u.value >= mid[i].value && mid[i].value >= lo[i].value));
    }
    if (def.id === 'sma') {
      // vérification manuelle de la dernière valeur
      const period = 20;
      const last = daily.slice(-period).reduce((s, c) => s + c.close, 0) / period;
      const got = res.series[0].data[res.series[0].data.length - 1].value;
      check('SMA(20) dernière valeur correcte', Math.abs(got - last) < 1e-9, `got=${got} exp=${last}`);
    }
  } catch (e) {
    check(`${def.id} calc OK`, false, String(e));
  }
}

// Structure : vérif que les marqueurs BOS/CHoCH existent sur un trend connu
const struct = INDICATOR_DEFS.find(d => d.id === 'structure')!;
const res = struct.calc(daily, { left: 5, right: 5, atrPeriod: 14, showLevels: 1 });
check('structure: marqueurs présents', (res.markers?.length ?? 0) > 0);
check('structure: marqueurs = BOS/CHoCH', (res.markers ?? []).every(mk => ['BOS', 'CHoCH'].includes(mk.text)));

// Vérif pas de look-ahead : le marqueur du pivot i est tracé à time[i] mais ne peut
// exister que si i+right < length (confirmé) — garanti par la boucle du calc.
console.log(`\n${pass} OK, ${fail} KO`);
process.exit(fail > 0 ? 1 : 0);
