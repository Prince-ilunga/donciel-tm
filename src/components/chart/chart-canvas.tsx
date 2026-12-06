"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — moteur de rendu (TradingView Lightweight Charts v5).
// - Charte unique réutilisée (jamais recréée au changement d'instrument/TF).
// - Navigation historique progressive : viewport préservé lors du
//   chargement de pages plus anciennes ; jamais de saut au live forcé.
// - Temps réel : series.update() par tick (pas de setData complet).
// - Indicateurs : recalcul complet à la clôture / chargement, throttlé
//   (300 ms) pendant les ticks.
// - Dessins : canvas overlay + DrawingEngine (pont de coordonnées).
// - Alertes : évaluées à chaque mise à jour de prix avec réarmement.
// ═════════════════════════════════════════════════════════════

import { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import {
  createChart,
  CandlestickSeries,
  BarSeries,
  LineSeries,
  AreaSeries,
  BaselineSeries,
  HistogramSeries,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
  type ISeriesMarkersPluginApi,
} from 'lightweight-charts';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { useChartStore } from '@/stores/chart-store';
import { createFeed } from '@/lib/chart/feedFactory';
import type { DataFeed } from '@/lib/chart/feed';
import { tfBySeconds, toHeikinAshi, type TimeframeDef } from '@/lib/chart/timeframes';
import { INDICATOR_DEFS, getIndicatorDef, defaultParams, hasMeaningfulVolume } from '@/lib/chart/indicators';
import { runCustomIndicator, type CustomIndicatorResult } from '@/lib/chart/sdk';
import { DrawingEngine, type ChartBridge } from '@/lib/chart/drawings';
import type { ChartCandle, ChartAlertTrigger } from '@/lib/chart/types';

export interface ChartCanvasHandle {
  goLive: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitContent: () => void;
  goToTimestamp: (time: number) => void;
  isAtLive: () => boolean;
  capture: () => void;
}

interface ChartCanvasProps {
  className?: string;
  /** Déclenché à chaque changement de prix live (alertes, légende). */
  onTick?: (price: number, time: number) => void;
  /** Alertes à évaluer (chargées par le parent). */
  alerts?: ChartAlertItem[];
  /** Déclenchement d'alerte (le parent rafraîchit sa liste). */
  onAlertTriggered?: (id: string, trigger: ChartAlertTrigger) => void;
}

export interface ChartAlertItem {
  id: string;
  name: string;
  symbol: string;
  timeframe: number;
  active: boolean;
  condition: { type: string; value: number; period?: number };
  lastTriggeredAt?: string | null;
  triggerHistory?: Array<{ at: number; price: number; value: number }>;
}

const INDICATOR_TICK_THROTTLE_MS = 300;

function chartThemeOptions(resolvedTheme: string | undefined) {
  const dark = resolvedTheme !== 'light';
  return {
    layout: {
      background: { color: dark ? '#0B0E13' : '#FFFFFF' },
      textColor: dark ? '#9CA3AF' : '#374151',
      fontFamily: 'ui-sans-serif, system-ui, sans-serif',
      panes: { separatorColor: dark ? '#1F2937' : '#E5E7EB', separatorHoverColor: dark ? '#374151' : '#D1D5DB' },
    },
    grid: {
      vertlines: { color: dark ? 'rgba(156,163,175,0.07)' : 'rgba(107,114,128,0.12)' },
      horzlines: { color: dark ? 'rgba(156,163,175,0.07)' : 'rgba(107,114,128,0.12)' },
    },
    crosshair: {
      mode: 0 as const,
      vertLine: { color: dark ? '#6B7280' : '#9CA3AF', labelBackgroundColor: '#1F2937' },
      horzLine: { color: dark ? '#6B7280' : '#9CA3AF', labelBackgroundColor: '#1F2937' },
    },
    timeScale: {
      borderColor: dark ? '#1F2937' : '#E5E7EB',
      rightOffset: 6,
      barSpacing: 8,
    },
    rightPriceScale: { borderColor: dark ? '#1F2937' : '#E5E7EB' },
  };
}

function decimalsFor(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 1000) return 2;
  if (abs >= 10) return 3;
  if (abs >= 1) return 4;
  return 6;
}

function fmtPrice(price: number | undefined): string {
  if (price === undefined || !Number.isFinite(price)) return '—';
  return price.toFixed(decimalsFor(price));
}

function fmtTime(timeSec: number): string {
  const d = new Date(timeSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ChartCanvas = forwardRef<ChartCanvasHandle, ChartCanvasProps>(function ChartCanvas(
  { className, onTick, alerts = [], onAlertTriggered },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const feedRef = useRef<DataFeed | null>(null);
  const engineRef = useRef<DrawingEngine | null>(null);
  const candlesRef = useRef<ChartCandle[]>([]);
  const displayRef = useRef<ChartCandle[]>([]);
  const indSeriesRef = useRef<Map<string, ISeriesApi<never>[]>>(new Map());
  const indMarkerRef = useRef<Map<string, ISeriesMarkersPluginApi<Time>>>(new Map());
  const alertPriceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  const atLiveRef = useRef(true);
  const lastIndRunRef = useRef(0);
  const customResultsRef = useRef<Map<string, CustomIndicatorResult>>(new Map());
  const alertedRef = useRef<Map<string, boolean>>(new Map()); // alerte déclenchée → réarmement
  const { resolvedTheme } = useTheme();

  const symbol = useChartStore((s) => s.symbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const chartType = useChartStore((s) => s.chartType);
  const indicators = useChartStore((s) => s.indicators);
  const customIndicators = useChartStore((s) => s.customIndicators);
  const drawings = useChartStore((s) => s.drawings);
  const activeTool = useChartStore((s) => s.activeTool);
  const selectedDrawingId = useChartStore((s) => s.selectedDrawingId);

  const [legend, setLegend] = useState<{ time?: number; o?: number; h?: number; l?: number; c?: number; v?: number; change?: number }>({});
  const [feedStatus, setFeedStatus] = useState<string>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [showGoLive, setShowGoLive] = useState(false);

  // ─── API impérative (contrôles de navigation) ────────────────

  useImperativeHandle(ref, () => ({
    goLive: () => chartRef.current?.timeScale().scrollToRealTime(),
    zoomIn: () => {
      const ts = chartRef.current?.timeScale();
      if (!ts) return;
      const r = ts.getVisibleLogicalRange();
      if (!r) return;
      const center = (r.from + r.to) / 2;
      const half = Math.max(4, (r.to - r.from) * 0.32);
      ts.setVisibleLogicalRange({ from: center - half, to: center + half });
    },
    zoomOut: () => {
      const ts = chartRef.current?.timeScale();
      if (!ts) return;
      const r = ts.getVisibleLogicalRange();
      if (!r) return;
      const center = (r.from + r.to) / 2;
      const half = (r.to - r.from) * 0.85;
      ts.setVisibleLogicalRange({ from: center - half, to: center + half });
    },
    fitContent: () => chartRef.current?.timeScale().fitContent(),
    goToTimestamp: (time: number) => {
      const candles = displayRef.current;
      const ts = chartRef.current?.timeScale();
      if (!ts || candles.length === 0) return;
      let idx = candles.findIndex((c) => c.time >= time);
      if (idx === -1) idx = candles.length - 1;
      const r = ts.getVisibleLogicalRange();
      const span = r ? r.to - r.from : 120;
      ts.setVisibleLogicalRange({ from: idx - span * 0.4, to: idx + span * 0.6 });
    },
    isAtLive: () => atLiveRef.current,
    capture: () => {
      const chart = chartRef.current;
      if (!chart) return;
      try {
        const shot = chart.takeScreenshot();
        const out = document.createElement('canvas');
        out.width = shot.width;
        out.height = shot.height;
        const ctx = out.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(shot, 0, 0);
        const overlay = overlayRef.current;
        if (overlay) {
          const scaleW = out.width / overlay.width;
          ctx.drawImage(overlay, 0, 0, overlay.width * scaleW, overlay.height * scaleW);
        }
        const a = document.createElement('a');
        a.href = out.toDataURL('image/png');
        a.download = `DONCIEL-CHART-${useChartStore.getState().symbolName}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.png`;
        a.click();
        toast.success('Capture enregistrée');
      } catch {
        toast.error('Capture impossible');
      }
    },
  }), []);

  // ─── Création de la charte (une seule fois) ──────────────────

  useEffect(() => {
    const el = containerRef.current;
    if (!el || chartRef.current) return;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      autoSize: true,
      ...chartThemeOptions(resolvedTheme),
      localization: {
        timeFormatter: (t: Time) => fmtTime(t as number),
      },
      // Cast : options larges (thème + localisation) — validation runtime LWC.
    } as never);
    chartRef.current = chart;

    // Légende au survol
    chart.subscribeCrosshairMove((param) => {
      const series = mainSeriesRef.current;
      if (!series) return;
      const t = param.time as number | undefined;
      if (t === undefined) return;
      const candles = candlesRef.current;
      const c = candles.find((x) => x.time === t);
      if (!c) return;
      setLegend({
        time: c.time, o: c.open, h: c.high, l: c.low, c: c.close,
        v: c.volume, change: c.open !== 0 ? ((c.close - c.open) / c.open) * 100 : 0,
      });
    });

    // Navigation historique progressive : proche du bord gauche → page suivante.
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range) return;
      const candles = candlesRef.current;
      const total = candles.length;
      if (total === 0) return;
      const atLive = range.to >= total - 3;
      atLiveRef.current = atLive;
      setShowGoLive(!atLive);
      const feed = feedRef.current;
      if (range.from < 40 && !atLive && feed && !feed.isExhausted()) {
        void feed.loadOlder();
      }
    });

    // Resize propre (autoSize gère la charte ; on redimensionne l'overlay).
    const ro = new ResizeObserver(() => {
      const overlay = overlayRef.current;
      if (overlay && el.clientWidth && el.clientHeight) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        overlay.width = el.clientWidth * dpr;
        overlay.height = el.clientHeight * dpr;
        overlay.style.width = `${el.clientWidth}px`;
        overlay.style.height = `${el.clientHeight}px`;
        const ctx = overlay.getContext('2d');
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        engineRef.current?.requestRender();
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      feedRef.current?.close();
      feedRef.current = null;
      engineRef.current?.destroy();
      engineRef.current = null;
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      indSeriesRef.current = new Map();
      indMarkerRef.current = new Map();
      alertPriceLinesRef.current = new Map();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Pont de coordonnées pour les dessins ────────────────────

  const buildBridge = useCallback((): ChartBridge => {
    const chart = chartRef.current!;
    const ts = chart.timeScale();
    const candles = () => displayRef.current;
    const idxForTime = (time: number): number => {
      const arr = candles();
      if (arr.length === 0) return NaN;
      const tfSec = arr.length >= 2 ? arr[1].time - arr[0].time : 3600;
      if (time <= arr[0].time) return (time - arr[0].time) / tfSec;
      if (time >= arr[arr.length - 1].time) return arr.length - 1 + (time - arr[arr.length - 1].time) / tfSec;
      let lo = 0;
      let hi = arr.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (arr[mid].time <= time) lo = mid; else hi = mid;
      }
      const span = arr[hi].time - arr[lo].time || 1;
      return lo + (time - arr[lo].time) / span;
    };
    return {
      timeToX: (time) => {
        const idx = idxForTime(time);
        if (!Number.isFinite(idx)) return null;
        try { return ts.logicalToCoordinate(idx as never); } catch { return null; }
      },
      xToTime: (x) => {
        try {
          const logical = ts.coordinateToLogical(x) as number | null;
          if (logical === null) return null;
          const arr = candles();
          const tfSec = arr.length >= 2 ? arr[1].time - arr[0].time : 3600;
          const i = Math.floor(logical);
          const frac = logical - i;
          if (i < 0) return arr[0].time + i * tfSec + frac * tfSec;
          if (i >= arr.length - 1) return arr[arr.length - 1].time + (logical - (arr.length - 1)) * tfSec;
          return arr[i].time + frac * (arr[i + 1].time - arr[i].time);
        } catch { return null; }
      },
      priceToY: (price) => {
        try { return mainSeriesRef.current?.priceToCoordinate(price as never) ?? null; } catch { return null; }
      },
      yToPrice: (y) => {
        try { return mainSeriesRef.current?.coordinateToPrice(y as never) as unknown as number ?? null; } catch { return null; }
      },
      width: () => containerRef.current?.clientWidth ?? 0,
      height: () => containerRef.current?.clientHeight ?? 0,
      barSpacing: () => {
        try { return (chart.options().timeScale as { barSpacing?: number }).barSpacing ?? 8; } catch { return 8; }
      },
      onViewChange: (cb) => {
        // LWC v5 : subscribe retourne void — le handler sert aussi à unsubscribe.
        ts.subscribeVisibleTimeRangeChange(cb as never);
        ts.subscribeVisibleLogicalRangeChange(cb as never);
        return () => {
          ts.unsubscribeVisibleTimeRangeChange(cb as never);
          ts.unsubscribeVisibleLogicalRangeChange(cb as never);
        };
      },
    };
  }, []);

  // ─── Applique les bougies à la série principale ──────────────

  const applyDisplayData = useCallback((resetView: boolean) => {
    const series = mainSeriesRef.current;
    const ts = chartRef.current?.timeScale();
    if (!series) return;
    const store = useChartStore.getState();
    const isHeikin = store.chartType === 'heikin';
    const display = isHeikin ? toHeikinAshi(candlesRef.current) : candlesRef.current;
    displayRef.current = display;
    const data = display.map((c) => ({
      time: c.time as UTCTimestamp,
      open: c.open, high: c.high, low: c.low, close: c.close,
    }));
    // Préserve le viewport si l'utilisateur navigue dans l'historique.
    const prevRange = resetView ? null : ts?.getVisibleLogicalRange() ?? null;
    series.setData(data as never);
    if (prevRange) {
      ts?.setVisibleLogicalRange(prevRange);
    }
    // Volume
    const vol = volumeSeriesRef.current;
    if (vol) {
      vol.setData(
        display.filter((c) => (c.volume ?? 0) > 0).map((c) => ({
          time: c.time as UTCTimestamp, value: c.volume ?? 0,
          color: c.close >= c.open ? 'rgba(22,163,74,0.45)' : 'rgba(220,38,38,0.45)',
        })) as never
      );
    }
  }, []);

  // ─── Séries principales (recréées seulement au changement de TYPE) ──

  useEffect(() => {
    const chart = chartRef.current;
    const el = containerRef.current;
    if (!chart || !el) return;
    // Supprime l'ancienne série principale + volume.
    if (mainSeriesRef.current) {
      try { chart.removeSeries(mainSeriesRef.current); } catch { /* noop */ }
      mainSeriesRef.current = null;
    }
    if (volumeSeriesRef.current) {
      try { chart.removeSeries(volumeSeriesRef.current); } catch { /* noop */ }
      volumeSeriesRef.current = null;
    }
    indSeriesRef.current.forEach((arr) => arr.forEach((s) => { try { chart.removeSeries(s); } catch { /* noop */ } }));
    indSeriesRef.current = new Map();
    indMarkerRef.current = new Map();

    const common = { priceLineVisible: false, lastValueVisible: false };
    let series: ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline'>;
    switch (chartType) {
      case 'heikin':
      case 'candles':
        series = chart.addSeries(CandlestickSeries, {
          ...common,
          upColor: '#16A34A', downColor: '#DC2626',
          borderUpColor: '#16A34A', borderDownColor: '#DC2626',
          wickUpColor: '#16A34A', wickDownColor: '#DC2626',
        });
        break;
      case 'bars':
        series = chart.addSeries(BarSeries, {
          ...common,
          upColor: '#16A34A', downColor: '#DC2626',
        });
        break;
      case 'line':
        series = chart.addSeries(LineSeries, { ...common, color: '#3B82F6', lineWidth: 2 });
        break;
      case 'area':
        series = chart.addSeries(AreaSeries, {
          ...common,
          lineColor: '#3B82F6', topColor: 'rgba(59,130,246,0.35)', bottomColor: 'rgba(59,130,246,0.02)', lineWidth: 2,
        });
        break;
      case 'baseline':
        series = chart.addSeries(BaselineSeries, {
          ...common,
          baseValue: { type: 'price', price: displayRef.current.length ? displayRef.current[0].open : 0 },
          topLineColor: '#16A34A', topFillColor1: 'rgba(22,163,74,0.28)', topFillColor2: 'rgba(22,163,74,0.05)',
          bottomLineColor: '#DC2626', bottomFillColor1: 'rgba(220,38,38,0.05)', bottomFillColor2: 'rgba(220,38,38,0.28)',
        });
        break;
      default:
        series = chart.addSeries(CandlestickSeries, { ...common, upColor: '#16A34A', downColor: '#DC2626', borderUpColor: '#16A34A', borderDownColor: '#DC2626', wickUpColor: '#16A34A', wickDownColor: '#DC2626' });
    }
    mainSeriesRef.current = series;
    applyDisplayData(true);

    // Panneau volume (pane 1) si le flux porte un volume réel.
    if (useChartStore.getState().hasVolume) {
      const vs = chart.addSeries(HistogramSeries, { priceScaleId: '', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 1);
      volumeSeriesRef.current = vs;
      try { chart.panes()[1]?.setStretchFactor?.(0.22); } catch { /* hauteur auto */ }
      applyDisplayData(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, symbol, applyDisplayData]);

  // ─── DataFeed : chargement initial, historique, temps réel ──

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    feedRef.current?.close();
    feedRef.current = null;
    let cancelled = false;
    const store = useChartStore.getState();
    const tf: TimeframeDef = tfBySeconds(timeframe) ?? { id: `${timeframe}s`, label: `${timeframe}s`, seconds: timeframe, derivGranularity: timeframe };
    void (async () => {
      // Chaîne de sources de marché standard (sources/registry.ts) :
      // la première joignable gagne, bascule automatique en cas d'échec.
      const feed = await createFeed(symbol, tf.seconds, {
      onStatus: (status, err) => {
        setFeedStatus(status);
        setError(err ?? null);
      },
      onSource: (label) => setSourceLabel(label),
      onHistory: (candles, source) => {
        candlesRef.current = candles;
        store.setHasVolume(hasMeaningfulVolume(candles));
        applyDisplayData(source === 'older'); // 'older' → préserve le viewport
        rebuildIndicators(true);
      },
      onCandle: (candle, closed) => {
        // Mise à jour incrémentale : le viewport n'est JAMAIS déplacé par les ticks.
        const arr = candlesRef.current;
        if (arr.length && arr[arr.length - 1].time === candle.time) {
          arr[arr.length - 1] = candle;
        } else if (!arr.length || candle.time > arr[arr.length - 1].time) {
          arr.push(candle);
        } else {
          return;
        }
        // Série principale
        const series = mainSeriesRef.current;
        if (series) {
          const display = useChartStore.getState().chartType === 'heikin'
            ? heikinUpdateLast(displayRef.current, candle)
            : candle;
          try { series.update({ time: candle.time as UTCTimestamp, open: display.open, high: display.high, low: display.low, close: display.close } as never); } catch { /* bougie hors plage */ }
        }
        const vol = volumeSeriesRef.current;
        if (vol && (candle.volume ?? 0) > 0) {
          try {
            vol.update({ time: candle.time as UTCTimestamp, value: candle.volume ?? 0, color: candle.close >= candle.open ? 'rgba(22,163,74,0.45)' : 'rgba(220,38,38,0.45)' } as never);
          } catch { /* noop */ }
        }
        setLivePrice(candle.close);
        onTick?.(candle.close, candle.time);
        evaluateAlerts(candle);
        // Indicateurs : throttlé pendant les ticks, immédiat à la clôture.
        const now = Date.now();
        if (closed || now - lastIndRunRef.current > INDICATOR_TICK_THROTTLE_MS) {
          lastIndRunRef.current = now;
          rebuildIndicators(!closed);
        }
      },
      });
      if (cancelled) { feed.close(); return; }
      feedRef.current = feed;
      await feed.loadInitial(600);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe]);

  // ─── Indicateurs : (re)construction des séries ───────────────

  const rebuildIndicators = useCallback(async (keepData = false) => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    if (!chart || !series) return;
    const store = useChartStore.getState();
    const candles = candlesRef.current;
    if (!keepData || candles.length === 0) {
      // Supprime toutes les séries d'indicateurs et reconstruit.
      indSeriesRef.current.forEach((arr) => arr.forEach((s) => { try { chart.removeSeries(s); } catch { /* noop */ } }));
      indSeriesRef.current = new Map();
      indMarkerRef.current.forEach((m) => { try { m.setMarkers([]); } catch { /* noop */ } });
      indMarkerRef.current = new Map();
    }

    // 1) Indicateurs intégrés
    const overlayCount = store.indicators.filter((i) => i.enabled).length;
    let paneCursor = volumeSeriesRef.current ? 2 : 1; // 0 = prix, 1 = volume (si présent)
    for (const inst of store.indicators) {
      if (!inst.enabled || inst.custom) continue;
      const def = getIndicatorDef(inst.type);
      if (!def) continue;
      if (def.needsVolume && !store.hasVolume) continue;
      const params = { ...defaultParams(def), ...inst.params };
      let result;
      try { result = def.calc(candles, params); } catch { continue; }
      renderIndicatorResult(inst.uid, def.overlay ? 0 : paneCursor, result, def.overlay);
      if (!def.overlay) paneCursor++;
    }

    // 2) Indicateurs personnalisés (async, worker sandbox)
    for (const inst of store.indicators) {
      if (!inst.enabled || !inst.custom) continue;
      const custom = store.customIndicators.find((c) => c.id === inst.type);
      if (!custom) continue;
      const res = await runCustomIndicator(custom.code, candles, inst.params);
      if (res.ok) {
        customResultsRef.current.set(inst.uid, res);
        const pane = res.meta.overlay ? 0 : paneCursor;
        if (!res.meta.overlay) paneCursor++;
        renderCustomResult(inst.uid, pane, res);
      } else {
        toast.error(`${custom.name} : ${res.error}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function renderIndicatorResult(uid: string, pane: number, result: ReturnType<NonNullable<ReturnType<typeof getIndicatorDef>>['calc']>, overlay: boolean) {
    const chart = chartRef.current;
    const candles = candlesRef.current;
    if (!chart) return;
    const existing = indSeriesRef.current.get(uid);
    if (!existing) {
      const created: ISeriesApi<never>[] = [];
      for (const s of result.series) {
        if (overlay && s.kind === 'line') {
          const opts = { color: s.color, lineWidth: (s.lineWidth ?? 1) as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: false };
          const line = chart.addSeries(LineSeries, opts, pane);
          if (s.fillTop && s.fillBottom) {
            line.applyOptions({ topColor: s.fillTop, bottomColor: s.fillBottom } as never);
          }
          created.push(line as unknown as ISeriesApi<never>);
        } else if (s.kind === 'histogram') {
          const hist = chart.addSeries(HistogramSeries, {
            color: s.color, base: s.base ?? 0, priceLineVisible: false, lastValueVisible: false,
            priceFormat: { type: 'volume' },
          }, pane);
          created.push(hist as unknown as ISeriesApi<never>);
        } else {
          const line = chart.addSeries(LineSeries, { color: s.color, lineWidth: (s.lineWidth ?? 1) as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: false }, pane);
          created.push(line as unknown as ISeriesApi<never>);
        }
      }
      indSeriesRef.current.set(uid, created);
    }
    const arr = indSeriesRef.current.get(uid);
    if (!arr) return;
    result.series.forEach((s, i) => {
      if (!arr[i]) return;
      const data = s.data.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value, ...(pt as { color?: string }).color ? { color: (pt as { color?: string }).color } : {} }));
      try { (arr[i] as unknown as ISeriesApi<'Line' | 'Histogram'>).setData(data as never); } catch { /* serie supprimée */ }
    });
    // Marqueurs (structure de marché) attachés à la série de prix.
    if (result.markers && result.markers.length > 0) {
      const main = mainSeriesRef.current;
      if (main) {
        let plugin = indMarkerRef.current.get(uid);
        if (!plugin) {
          plugin = createSeriesMarkers(main as never, []);
          indMarkerRef.current.set(uid, plugin);
        }
        const markers: SeriesMarker<Time>[] = result.markers.map((m) => ({
          time: m.time as UTCTimestamp,
          position: m.position,
          shape: m.shape,
          text: m.text,
          color: m.color,
        }));
        try { plugin.setMarkers(markers); } catch { /* noop */ }
      }
    }
    void candles;
  }

  function renderCustomResult(uid: string, pane: number, res: CustomIndicatorResult) {
    const chart = chartRef.current;
    if (!chart) return;
    const existing = indSeriesRef.current.get(uid);
    if (existing) {
      existing.forEach((s) => { try { chart.removeSeries(s); } catch { /* noop */ } });
      indSeriesRef.current.delete(uid);
    }
    const created: ISeriesApi<never>[] = [];
    for (const plot of res.plots) {
      if (plot.type === 'histogram') {
        const hist = chart.addSeries(HistogramSeries, { color: plot.color, base: plot.base ?? 0, priceLineVisible: false, lastValueVisible: false }, pane);
        hist.setData(plot.data.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })) as never);
        created.push(hist as unknown as ISeriesApi<never>);
      } else {
        const line = chart.addSeries(LineSeries, { color: plot.color, lineWidth: (plot.lineWidth ?? 2) as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: false }, pane);
        line.setData(plot.data.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.value })) as never);
        created.push(line as unknown as ISeriesApi<never>);
      }
    }
    indSeriesRef.current.set(uid, created);
    // Signaux → marqueurs sur la série de prix.
    if (res.signals.length > 0) {
      const main = mainSeriesRef.current;
      if (main) {
        let plugin = indMarkerRef.current.get(uid);
        if (!plugin) {
          plugin = createSeriesMarkers(main as never, []);
          indMarkerRef.current.set(uid, plugin);
        }
        try {
          plugin.setMarkers(res.signals.map((s) => ({
            time: s.time as UTCTimestamp,
            position: s.direction === 'up' ? 'belowBar' : 'aboveBar',
            shape: s.direction === 'up' ? 'arrowUp' : 'arrowDown',
            text: s.text,
            color: s.direction === 'up' ? '#16A34A' : '#DC2626',
          })));
        } catch { /* noop */ }
      }
    }
  }

  // Recalcul quand la config d'indicateurs change.
  useEffect(() => {
    void rebuildIndicators(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators, customIndicators, rebuildIndicators]);

  // ─── Dessins : moteur + overlay ─────────────────────────────

  useEffect(() => {
    const overlay = overlayRef.current;
    const el = containerRef.current;
    if (!overlay || !el || engineRef.current) return;
    const engine = new DrawingEngine(
      overlay,
      buildBridge(),
      {
        onCommit: (d) => useChartStore.getState().commitDrawing(d),
        onUpdate: (d) => {
          if ((d.tool as string) === 'deleted') {
            // Suppression via touche Delete → utilise removeDrawing
            useChartStore.getState().removeDrawing(d.symbol, d.id);
          } else {
            useChartStore.getState().updateDrawing(d);
          }
        },
        onSelect: (id) => useChartStore.getState().selectDrawing(id),
        getTool: () => useChartStore.getState().activeTool,
      },
      symbol
    );
    engine.setRenderCallback(() => {
      // Rendu des séries d'indicateurs déjà géré par LWC ; rien à faire ici.
    });
    engineRef.current = engine;
    // Hook devtools/tests : moteur de dessins inspectable côté client.
    (window as unknown as { __doncielChartEngine?: unknown }).__doncielChartEngine = engine;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildBridge]);

  useEffect(() => { engineRef.current?.setTool(activeTool); }, [activeTool]);
  useEffect(() => { engineRef.current?.setSelected(selectedDrawingId); }, [selectedDrawingId]);
  useEffect(() => {
    engineRef.current?.setSymbol(symbol);
  }, [symbol]);
  useEffect(() => {
    engineRef.current?.setDrawings(drawings[symbol] ?? []);
  }, [drawings, symbol]);

  // pointer-events : actif si outil de dessin ou dessin sélectionné.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.style.pointerEvents = activeTool !== 'cursor' || selectedDrawingId ? 'auto' : 'none';
  }, [activeTool, selectedDrawingId]);

  // ─── Alertes : lignes de prix sur la charte ─────────────────

  useEffect(() => {
    const main = mainSeriesRef.current;
    if (!main) return;
    const wanted = new Set(alerts.filter((a) => a.active && a.symbol === symbol).map((a) => a.id));
    // Supprime les lignes obsolètes
    alertPriceLinesRef.current.forEach((line, id) => {
      if (!wanted.has(id)) {
        try { main.removePriceLine(line); } catch { /* noop */ }
        alertPriceLinesRef.current.delete(id);
      }
    });
    // Ajoute / met à jour
    for (const a of alerts) {
      if (!a.active || a.symbol !== symbol) continue;
      if (alertPriceLinesRef.current.has(a.id)) continue;
      try {
        const line = main.createPriceLine({
          price: a.condition.value,
          color: '#F59E0B',
          lineWidth: 1,
          lineStyle: 2, // dashed
          axisLabelVisible: true,
          title: `🔔 ${a.name}`,
        });
        alertPriceLinesRef.current.set(a.id, line);
      } catch { /* noop */ }
    }
  }, [alerts, symbol]);

  // ─── Évaluation des alertes ─────────────────────────────────

  const evaluateAlerts = useCallback((candle: ChartCandle) => {
    const items = alertsRef.current;
    if (items.length === 0) return;
    const price = candle.close;
    for (const a of items) {
      if (!a.active || a.symbol !== useChartStore.getState().symbol) continue;
      const cond = a.condition;
      let hit = false;
      let value = price;
      switch (cond.type) {
        case 'price_above': hit = price >= cond.value; break;
        case 'price_below': hit = price <= cond.value; break;
        case 'price_cross_up': hit = price >= cond.value && (alertedRef.current.get(a.id) === undefined ? true : !alertedRef.current.get(a.id)); break;
        case 'price_cross_down': hit = price <= cond.value; break;
        case 'rsi_above':
        case 'rsi_below': {
          const def = getIndicatorDef('rsi');
          if (!def) break;
          const r = def.calc(candlesRef.current, { period: cond.period ?? 14, color: '#8B5CF6' });
          const last = r.series[0]?.data[r.series[0].data.length - 1];
          value = last?.value ?? price;
          hit = cond.type === 'rsi_above' ? value >= cond.value : value <= cond.value;
          break;
        }
        case 'ema_cross_up':
        case 'ema_cross_down': {
          const def = getIndicatorDef('ema');
          if (!def) break;
          const r = def.calc(candlesRef.current, { period: cond.period ?? 21, color: '#F59E0B' });
          const emaArr = r.series[0].data;
          const last = emaArr[emaArr.length - 1];
          const prev = emaArr[emaArr.length - 2];
          if (!last || !prev) break;
          value = last.value;
          hit = cond.type === 'ema_cross_up' ? prev.value <= cond.value && last.value > cond.value : prev.value >= cond.value && last.value < cond.value;
          break;
        }
        case 'macd_cross_up':
        case 'macd_cross_down': {
          const def = getIndicatorDef('macd');
          if (!def) break;
          const r = def.calc(candlesRef.current, { fast: 12, slow: 26, signal: 9, colorLine: '#3B82F6', colorSignal: '#F59E0B', colorHist: '#6B7280' });
          const macdLine = r.series[1]?.data;
          const sigLine = r.series[2]?.data;
          if (!macdLine || !sigLine || macdLine.length < 2 || sigLine.length < 2) break;
          const m1 = macdLine[macdLine.length - 1].value, s1 = sigLine[sigLine.length - 1].value;
          const m0 = macdLine[macdLine.length - 2].value, s0 = sigLine[sigLine.length - 2].value;
          value = m1;
          hit = cond.type === 'macd_cross_up' ? m0 <= s0 && m1 > s1 : m0 >= s0 && m1 < s1;
          break;
        }
      }
      if (!hit) {
        // Réarmement pour les conditions continues (above/below).
        if (cond.type === 'price_above' && price < cond.value) alertedRef.current.set(a.id, false);
        if (cond.type === 'price_below' && price > cond.value) alertedRef.current.set(a.id, false);
        continue;
      }
      const already = alertedRef.current.get(a.id) === true;
      if (already) continue; // pas de duplication
      alertedRef.current.set(a.id, true);
      const trigger: ChartAlertTrigger = { at: Date.now(), price, value };
      toast(`🔔 ${a.name} — ${fmtPrice(price)}`, { description: `Condition : ${cond.type.replace(/_/g, ' ')} ${cond.value}` });
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(`DONCIEL CHART — ${a.name}`, { body: `${useChartStore.getState().symbolName} @ ${fmtPrice(price)}` });
        }
      } catch { /* notifications indisponibles */ }
      void fetch(`/api/chart/alerts/${a.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trigger),
      }).catch(() => { /* historique non persisté */ });
      onAlertTriggeredRef.current?.(a.id, trigger);
    }
  }, []);

  const alertsRef = useRef<ChartAlertItem[]>([]);
  const onAlertTriggeredRef = useRef<((id: string, t: ChartAlertTrigger) => void) | undefined>(undefined);
  useEffect(() => {
    alertsRef.current = alerts;
    onAlertTriggeredRef.current = onAlertTriggered;
  }, [alerts, onAlertTriggered]);

  // ─── Thème ──────────────────────────────────────────────────

  useEffect(() => {
    chartRef.current?.applyOptions(chartThemeOptions(resolvedTheme) as never);
    engineRef.current?.requestRender();
  }, [resolvedTheme]);

  return (
    // Le composant parent contrôle le positionnement (absolute inset-0) —
    // ne pas fusionner avec `relative` (conflit de classes Tailwind).
    <div className={className ?? 'h-full w-full relative'} data-testid="donciel-chart-canvas">
      {/* Légende OHLC */}
      <div className="absolute top-2 left-3 z-20 pointer-events-none flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono text-foreground/80 bg-background/60 backdrop-blur-sm rounded-md px-2 py-1 border border-border/40">
        <span className="font-semibold text-foreground">{useChartStore.getState().symbolName} · {tfBySeconds(timeframe)?.label ?? timeframe}</span>
        {legend.o !== undefined ? (
          <>
            <span>O <span className={legend.c! >= legend.o! ? 'text-green-500' : 'text-red-500'}>{fmtPrice(legend.o)}</span></span>
            <span>H <span className={legend.c! >= legend.o! ? 'text-green-500' : 'text-red-500'}>{fmtPrice(legend.h)}</span></span>
            <span>L <span className={legend.c! >= legend.o! ? 'text-green-500' : 'text-red-500'}>{fmtPrice(legend.l)}</span></span>
            <span>C <span className={legend.c! >= legend.o! ? 'text-green-500' : 'text-red-500'}>{fmtPrice(legend.c)}</span></span>
            {legend.change !== undefined && (
              <span className={legend.change >= 0 ? 'text-green-500' : 'text-red-500'}>
                {legend.change >= 0 ? '+' : ''}{legend.change.toFixed(2)}%
              </span>
            )}
            {legend.v !== undefined && legend.v > 0 && <span>Vol {legend.v.toLocaleString('fr-FR')}</span>}
            <span className="text-muted-foreground">{fmtTime(legend.time ?? 0)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">{livePrice ? `Dernier : ${fmtPrice(livePrice)}` : '—'}</span>
        )}
      </div>

      {/* Statut du flux */}
      <div className="absolute top-2 right-3 z-20 pointer-events-none flex items-center gap-2">
        {feedStatus === 'live' && <span className="flex items-center gap-1.5 text-[11px] text-green-500"><span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />Live</span>}
        {feedStatus === 'loading' && <span className="text-[11px] text-muted-foreground">Chargement…</span>}
        {feedStatus === 'loading-history' && <span className="text-[11px] text-muted-foreground">Historique…</span>}
        {feedStatus === 'error' && <span className="text-[11px] text-red-500">Erreur de flux</span>}
        {sourceLabel && <span className="text-[10px] text-muted-foreground/70">· {sourceLabel}</span>}
      </div>

      {/* Retour au live */}
      {showGoLive && (
        <button
          onClick={() => { chartRef.current?.timeScale().scrollToRealTime(); }}
          className="absolute bottom-8 right-3 z-20 px-3 py-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground shadow-lg hover:opacity-90 transition-opacity"
        >
          → Retour au live
        </button>
      )}

      {error && (
        <div className="absolute inset-x-4 top-10 z-20 text-xs text-red-500 bg-red-500/10 border border-red-500/30 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div ref={containerRef} className="absolute inset-0" />
      <canvas
        ref={overlayRef}
        className="absolute inset-0 z-10"
        style={{ pointerEvents: activeTool !== 'cursor' || selectedDrawingId ? 'auto' : 'none' }}
      />
    </div>
  );
});

/** Recalcule uniquement la dernière bougie Heikin Ashi (formule standard). */
function heikinUpdateLast(display: ChartCandle[], src: ChartCandle): ChartCandle {
  const prev = display.length >= 2 ? display[display.length - 2] : src;
  const open = (prev.open + prev.close) / 2;
  const close = (src.open + src.high + src.low + src.close) / 4;
  return {
    time: src.time,
    open,
    close,
    high: Math.max(src.high, open, close),
    low: Math.min(src.low, open, close),
    volume: src.volume,
  };
}

// Références des indicateurs intégrés utilisées par l'évaluation d'alertes.
void INDICATOR_DEFS;
