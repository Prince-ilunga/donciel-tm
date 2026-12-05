// ═════════════════════════════════════════════════════════════
// DONCIEL INDICATOR LAB — runtime sécurisé des indicateurs personnalisés.
//
// Isolation :
// - Exécution dans un Web Worker dédié (pas d'accès au DOM ni aux cookies).
// - fetch / XMLHttpRequest / WebSocket / importScripts / Worker sont
//   supprimés du worker avant exécution → aucune requête réseau possible.
// - Aucune donnée d'authentification ne circule vers le worker (uniquement
//   bougies + params). Le worker ne peut PAS toucher au compte Deriv.
// - Timeout strict : le worker est terminé (terminate) après le délai.
// - Limites : 20 000 bougies max, 8 séries max, 5 000 marqueurs max.
//
// API SDK exposée au script utilisateur (voir docs/donciel-chart-pro/SDK.md) :
// indicator({ name, overlay }), plot(data, { title, color, type, base, lineWidth }),
// signal(data, { text, direction }), et les fonctions SMA/EMA/WMA/RSI/MACD/ATR/
// Highest/Lowest/Crossover/Crossunder/Stdev + open/high/low/close/volume/time.
// ═════════════════════════════════════════════════════════════

import type { ChartCandle } from './types';

export interface CustomPlot {
  title: string;
  color: string;
  type: 'line' | 'histogram' | 'baseline';
  base?: number;
  lineWidth?: number;
  data: Array<{ time: number; value: number }>;
}

export interface CustomSignal {
  time: number;
  text: string;
  direction: 'up' | 'down';
}

export interface CustomIndicatorResult {
  meta: { name: string; overlay: boolean };
  plots: CustomPlot[];
  signals: CustomSignal[];
}

export interface CustomRunError {
  ok: false;
  error: string;
}

export type CustomRunOutcome =
  | ({ ok: true } & CustomIndicatorResult)
  | CustomRunError;

const MAX_CANDLES = 20000;
const MAX_PLOTS = 8;
const MAX_SIGNALS = 5000;
const DEFAULT_TIMEOUT_MS = 3000;

// ─── Code source du worker (chaîne, créée via Blob URL) ─────

function workerSource(): string {
  return `
"use strict";
// Durcissement : aucune capacité réseau / sous-worker / timer dans le sandbox.
try {
  self.fetch = undefined;
  self.XMLHttpRequest = undefined;
  self.WebSocket = undefined;
  self.EventSource = undefined;
  self.importScripts = undefined;
  self.Worker = undefined;
  self.navigator = undefined;
  self.location = undefined;
} catch (e) { /* noop */ }

self.onmessage = function (e) {
  var payload = e.data || {};
  var code = String(payload.code || "");
  var candles = payload.candles || [];
  var params = payload.params || {};
  var MAX_PLOTS = ${MAX_PLOTS};
  var MAX_SIGNALS = ${MAX_SIGNALS};

  var open = [], high = [], low = [], close = [], volume = [], time = [];
  for (var i = 0; i < candles.length; i++) {
    open[i] = candles[i].open; high[i] = candles[i].high;
    low[i] = candles[i].low; close[i] = candles[i].close;
    volume[i] = candles[i].volume !== undefined ? candles[i].volume : 0;
    time[i] = candles[i].time;
  }

  function isNum(v) { return typeof v === "number" && isFinite(v); }

  function align(series) {
    // Accepte un tableau aligné sur les bougies (null autorisé pour warmup)
    var out = [];
    for (var i = 0; i < candles.length; i++) {
      var v = series[i];
      if (isNum(v)) out.push({ time: time[i], value: v });
    }
    return out;
  }

  // ── Fonctions SDK ──
  function SMA(values, period) {
    period = Math.max(1, period | 0);
    var out = new Array(values.length).fill(null), sum = 0, n = 0;
    for (var i = 0; i < values.length; i++) {
      var v = values[i]; if (v === null || v === undefined) { sum = 0; n = 0; continue; }
      sum += v; n++;
      if (n > period) { sum -= values[i - period]; n = period; }
      if (n === period) out[i] = sum / period;
    }
    return out;
  }
  function EMA(values, period) {
    period = Math.max(1, period | 0);
    var out = new Array(values.length).fill(null);
    var k = 2 / (period + 1), prev = null, seed = 0, sc = 0;
    for (var i = 0; i < values.length; i++) {
      var v = values[i]; if (v === null || v === undefined) continue;
      if (prev === null) { seed += v; sc++; if (sc === period) { prev = seed / period; out[i] = prev; } }
      else { prev = v * k + prev * (1 - k); out[i] = prev; }
    }
    return out;
  }
  function WMA(values, period) {
    period = Math.max(1, period | 0);
    var out = new Array(values.length).fill(null), denom = period * (period + 1) / 2;
    for (var i = period - 1; i < values.length; i++) {
      var acc = 0, ok = true;
      for (var j = 0; j < period; j++) {
        var v = values[i - period + 1 + j];
        if (v === null || v === undefined) { ok = false; break; }
        acc += v * (j + 1);
      }
      if (ok) out[i] = acc / denom;
    }
    return out;
  }
  function RSI(closes, period) {
    period = Math.max(2, period | 0);
    var out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    var g = 0, l = 0, i;
    for (i = 1; i <= period; i++) { var d = closes[i] - closes[i - 1]; if (d >= 0) g += d; else l -= d; }
    var ag = g / period, al = l / period;
    out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    for (i = period + 1; i < closes.length; i++) {
      var dd = closes[i] - closes[i - 1];
      ag = (ag * (period - 1) + Math.max(dd, 0)) / period;
      al = (al * (period - 1) + Math.max(-dd, 0)) / period;
      out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    return out;
  }
  function MACD(closes, fast, slow, signal) {
    var f = EMA(closes, fast), s = EMA(closes, slow);
    var line = closes.map(function (_, i) { return f[i] !== null && s[i] !== null ? f[i] - s[i] : null; });
    var sig = EMA(line, signal);
    return { macd: line, signal: sig };
  }
  function ATR(c, period) {
    period = Math.max(2, period | 0);
    var out = new Array(c.length).fill(null);
    if (c.length <= period) return out;
    var tr = [c[0].high - c[0].low];
    for (var i = 1; i < c.length; i++) {
      tr.push(Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)));
    }
    var acc = 0, j;
    for (j = 1; j <= period; j++) acc += tr[j];
    var prev = acc / period; out[period] = prev;
    for (j = period + 1; j < c.length; j++) { prev = (prev * (period - 1) + tr[j]) / period; out[j] = prev; }
    return out;
  }
  function Highest(values, period) {
    var out = new Array(values.length).fill(null);
    for (var i = period - 1; i < values.length; i++) {
      var m = -Infinity, ok = true;
      for (var j = i - period + 1; j <= i; j++) { var v = values[j]; if (v === null || v === undefined) { ok = false; break; } if (v > m) m = v; }
      if (ok) out[i] = m;
    }
    return out;
  }
  function Lowest(values, period) {
    var out = new Array(values.length).fill(null);
    for (var i = period - 1; i < values.length; i++) {
      var m = Infinity, ok = true;
      for (var j = i - period + 1; j <= i; j++) { var v = values[j]; if (v === null || v === undefined) { ok = false; break; } if (v < m) m = v; }
      if (ok) out[i] = m;
    }
    return out;
  }
  function Stdev(values, period) {
    var out = new Array(values.length).fill(null);
    for (var i = period - 1; i < values.length; i++) {
      var s = 0, ok = true, j;
      for (j = i - period + 1; j <= i; j++) { var v = values[j]; if (v === null || v === undefined) { ok = false; break; } s += v; }
      if (!ok) continue;
      var mean = s / period, sq = 0;
      for (j = i - period + 1; j <= i; j++) sq += Math.pow(values[j] - mean, 2);
      out[i] = Math.sqrt(sq / period);
    }
    return out;
  }
  function Crossover(a, b) {
    var out = new Array(a.length).fill(false);
    for (var i = 1; i < a.length; i++) {
      out[i] = a[i] !== null && b[i] !== null && a[i - 1] !== null && b[i - 1] !== null
        && a[i - 1] <= b[i - 1] && a[i] > b[i];
    }
    return out;
  }
  function Crossunder(a, b) {
    var out = new Array(a.length).fill(false);
    for (var i = 1; i < a.length; i++) {
      out[i] = a[i] !== null && b[i] !== null && a[i - 1] !== null && b[i - 1] !== null
        && a[i - 1] >= b[i - 1] && a[i] < b[i];
    }
    return out;
  }

  var meta = { name: "Indicateur personnalisé", overlay: false };
  var plots = [], signals = [];

  function plot(data, opts) {
    opts = opts || {};
    if (plots.length >= MAX_PLOTS) throw new Error("Trop de séries (max " + MAX_PLOTS + ")");
    var aligned = align(data);
    if (aligned.length > candles.length) throw new Error("Série plus longue que les bougies");
    var type = opts.type === "histogram" || opts.type === "baseline" ? opts.type : "line";
    plots.push({
      title: String(opts.title || "Plot " + (plots.length + 1)),
      color: String(opts.color || "#3B82F6"),
      type: type,
      base: isNum(opts.base) ? opts.base : undefined,
      lineWidth: isNum(opts.lineWidth) ? Math.max(1, Math.min(4, opts.lineWidth)) : 2,
      data: aligned
    });
  }
  function signal(data, opts) {
    opts = opts || {};
    if (signals.length >= MAX_SIGNALS) throw new Error("Trop de marqueurs (max " + MAX_SIGNALS + ")");
    for (var i = 0; i < data.length && signals.length < MAX_SIGNALS; i++) {
      if (data[i]) {
        signals.push({
          time: time[i],
          text: String(opts.text || ""),
          direction: opts.direction === "down" ? "down" : "up"
        });
      }
    }
  }
  function indicator(metaArg) {
    if (metaArg && typeof metaArg === "object") {
      if (typeof metaArg.name === "string") meta.name = metaArg.name.slice(0, 60);
      meta.overlay = !!metaArg.overlay;
    }
  }

  try {
    var fn = new Function(
      "open","high","low","close","volume","time","params",
      "SMA","EMA","WMA","RSI","MACD","ATR","Highest","Lowest","Crossover","Crossunder","Stdev",
      "plot","signal","indicator",
      '"use strict";' + code
    );
    fn(open, high, low, close, volume, time, params,
       SMA, EMA, WMA, RSI, MACD, ATR, Highest, Lowest, Crossover, Crossunder, Stdev,
       plot, signal, indicator);
    self.postMessage({ ok: true, meta: meta, plots: plots, signals: signals });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message ? err.message : err) });
  }
};
`;
}

let blobUrl: string | null = null;
function getWorkerUrl(): string {
  if (!blobUrl && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    blobUrl = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
  }
  return blobUrl as unknown as string;
}

/**
 * Exécute un script d'indicateur personnalisé dans le sandbox.
 * - Worker neuf à chaque exécution (pas d'état résiduel).
 * - Terminé après `timeoutMs` (default 3 s).
 * - Validation stricte des sorties avant retour.
 */
export function runCustomIndicator(
  code: string,
  candles: ChartCandle[],
  params: Record<string, number | string> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<CustomRunOutcome> {
  return new Promise((resolve) => {
    if (!code || !code.trim()) {
      resolve({ ok: false, error: 'Script vide.' });
      return;
    }
    if (code.length > 100_000) {
      resolve({ ok: false, error: 'Script trop long (max 100 000 caractères).' });
      return;
    }
    if (candles.length === 0) {
      resolve({ ok: false, error: 'Aucune bougie chargée : impossible de prévisualiser.' });
      return;
    }
    let worker: Worker | null = null;
    let done = false;
    const finish = (r: CustomRunOutcome) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker?.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, error: `Temps d'exécution dépassé (${timeoutMs / 1000} s) — boucle infinie ou calcul trop lourd.` });
    }, timeoutMs);
    try {
      worker = new Worker(getWorkerUrl());
      worker.onmessage = (ev: MessageEvent) => {
        const d = ev.data as { ok: boolean; error?: string; meta?: { name: string; overlay: boolean }; plots?: CustomPlot[]; signals?: CustomSignal[] };
        if (!d?.ok) { finish({ ok: false, error: d?.error ?? 'Erreur inconnue' }); return; }
        // Validation finale côté main thread (ne jamais faire confiance au worker).
        const plots = (d.plots ?? []).slice(0, MAX_PLOTS).map((p) => ({
          ...p,
          title: String(p.title || 'Plot').slice(0, 60),
          color: /^#[0-9A-Fa-f]{3,8}$/.test(p.color) ? p.color : '#3B82F6',
          data: Array.isArray(p.data)
            ? p.data
                .filter((pt) => pt && Number.isFinite(pt.time) && Number.isFinite(pt.value))
                .slice(0, MAX_CANDLES)
            : [],
        }));
        const signals = (d.signals ?? [])
          .filter((s) => s && Number.isFinite(s.time))
          .slice(0, MAX_SIGNALS)
          .map((s) => ({ time: s.time, text: String(s.text || '').slice(0, 40), direction: s.direction === 'down' ? 'down' as const : 'up' as const }));
        finish({
          ok: true,
          meta: { name: String(d.meta?.name ?? 'Personnalisé').slice(0, 60), overlay: !!d.meta?.overlay },
          plots,
          signals,
        });
      };
      worker.onerror = (e) => {
        finish({ ok: false, error: `Erreur du script : ${e.message || 'inconnue'}` });
      };
      const safe = candles.slice(0, MAX_CANDLES).map((c) => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close,
        volume: c.volume ?? 0,
      }));
      worker.postMessage({ code, candles: safe, params });
    } catch (err) {
      finish({ ok: false, error: err instanceof Error ? err.message : 'Worker indisponible' });
    }
  });
}

/** Exemple prêt à l'emploi pour le LAB (documenté dans SDK.md). */
export const SAMPLE_INDICATOR_CODE = `indicator({ name: "DONCIEL TREND PRO", overlay: true });

const fast = EMA(close, 9);
const slow = EMA(close, 21);

plot(fast, { title: "EMA rapide", color: "#16A34A" });
plot(slow, { title: "EMA lente", color: "#DC2626" });

const up = Crossover(fast, slow);
const down = Crossunder(fast, slow);

signal(up, { text: "Cross up", direction: "up" });
signal(down, { text: "Cross down", direction: "down" });`;
