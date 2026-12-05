"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type UTCTimestamp,
} from "lightweight-charts";
import type { BrokerCandle } from "@/lib/broker/types";

// ═════════════════════════════════════════════════════════════
// Charte en chandeliers alimentée par l'API publique Deriv
// (bougies ticks_history) + mise à jour temps réel via SSE ticks.
// LECTURE SEULE : aucune interaction d'ordre n'existe.
// ═════════════════════════════════════════════════════════════

export interface DerivCandleChartHandle {
  /** Capture PNG (data URL) du graphique, ou null si indisponible. */
  takeScreenshot: () => string | null;
}

interface DerivCandleChartProps {
  symbol: string;
  granularity: number;
  theme: "light" | "dark";
  refreshKey?: number;
  /** Notifié à chaque tick temps réel (pour l'affichage du cours). */
  onQuote?: (quote: { symbol: string; quote: number; epoch: number; pipSize?: number }) => void;
  /** Expose le handle (capture d'écran) au parent une fois le graphique prêt. */
  onReady?: (handle: DerivCandleChartHandle) => void;
}

interface Bar {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}

function decimalsForPrice(price: number): number {
  if (price >= 100) return 2;
  if (price >= 10) return 3;
  if (price >= 1) return 4;
  return 5;
}

function decimalsForPipSize(pipSize: number): number {
  return Math.max(0, Math.min(8, Math.round(-Math.log10(pipSize))));
}

const THEME_COLORS = {
  dark: {
    background: "#0b1120",
    text: "#94a3b8",
    grid: "rgba(148, 163, 184, 0.10)",
    border: "rgba(148, 163, 184, 0.20)",
  },
  light: {
    background: "#ffffff",
    text: "#475569",
    grid: "rgba(15, 23, 42, 0.06)",
    border: "rgba(15, 23, 42, 0.12)",
  },
} as const;

export function DerivCandleChart({
  symbol,
  granularity,
  theme,
  refreshKey = 0,
  onQuote,
  onReady,
}: DerivCandleChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lastBarRef = useRef<Bar | null>(null);
  const granularityRef = useRef(granularity);
  const onQuoteRef = useRef(onQuote);
  const onReadyRef = useRef(onReady);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Synchronisation des refs hors rendu (déclarés avant la création du graphique)
  useEffect(() => {
    granularityRef.current = granularity;
  }, [granularity]);
  useEffect(() => {
    onQuoteRef.current = onQuote;
    onReadyRef.current = onReady;
  });

  // ─── Création du graphique + chargement des bougies ───────────
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !symbol) return;

    const colors = THEME_COLORS[theme];
    let disposed = false;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 420,
      layout: {
        background: { type: ColorType.Solid, color: colors.background },
        textColor: colors.text,
        fontSize: 12,
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      rightPriceScale: { borderColor: colors.border },
      timeScale: {
        borderColor: colors.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
      crosshair: { mode: CrosshairMode.Normal },
    });
    chartRef.current = chart;

    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
      borderVisible: false,
    });
    seriesRef.current = series;
    lastBarRef.current = null;

    // Resize responsive
    const observer = new ResizeObserver(() => {
      const el = containerRef.current;
      if (!el || !chartRef.current) return;
      chartRef.current.applyOptions({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    });
    observer.observe(container);

    // Handle exposé au parent (capture PNG)
    onReadyRef.current?.({
      takeScreenshot: () => {
        try {
          const src = chart.takeScreenshot();
          const out = document.createElement("canvas");
          out.width = src.width;
          out.height = src.height;
          const ctx = out.getContext("2d");
          if (!ctx) return src.toDataURL("image/png");
          ctx.fillStyle = colors.background;
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(src, 0, 0);
          return out.toDataURL("image/png");
        } catch {
          return null;
        }
      },
    });

    // Chargement des bougies (run async : setState via le flux asynchrone)
    let fetchCancelled = false;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/broker/candles?symbol=${encodeURIComponent(symbol)}&granularity=${granularity}&count=300`
        );
        const data = await res.json();
        if (disposed || fetchCancelled) return;
        if (!res.ok) throw new Error(data.error || "Erreur de chargement");
        const candles: BrokerCandle[] = data.candles || [];
        const bars: Bar[] = candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        if (bars.length > 0) {
          const precision = decimalsForPrice(bars[bars.length - 1].close);
          series.applyOptions({
            priceFormat: { type: "price", precision, minMove: 1 / Math.pow(10, precision) },
          });
        }
        series.setData(bars as CandlestickData<UTCTimestamp>[]);
        lastBarRef.current = bars.length > 0 ? bars[bars.length - 1] : null;
        chart.timeScale().fitContent();
        setLoading(false);
      } catch (e) {
        if (disposed || fetchCancelled) return;
        setError(e instanceof Error ? e.message : "Erreur de chargement");
        setLoading(false);
      }
    };
    run();

    return () => {
      disposed = true;
      observer.disconnect();
      chart.remove();
      if (chartRef.current === chart) {
        chartRef.current = null;
        seriesRef.current = null;
      }
    };
  }, [symbol, granularity, theme, refreshKey, retryCount]);

  // ─── Flux temps réel (SSE ticks Deriv) ────────────────────────
  useEffect(() => {
    if (!symbol) return;
    const es = new EventSource(
      `/api/broker/quotes?symbols=${encodeURIComponent(symbol)}`
    );

    const onQuoteEvent = (event: MessageEvent) => {
      try {
        const q = JSON.parse(event.data) as {
          symbol: string;
          quote: number;
          epoch: number;
          pipSize?: number;
        };
        onQuoteRef.current?.(q);

        const series = seriesRef.current;
        const g = granularityRef.current;
        const last = lastBarRef.current;
        if (!series || !Number.isFinite(q.quote)) return;

        // Ajuste la précision selon le pipSize réel
        if (q.pipSize && q.pipSize > 0) {
          const precision = decimalsForPipSize(q.pipSize);
          series.applyOptions({
            priceFormat: { type: "price", precision, minMove: 1 / Math.pow(10, precision) },
          });
        }

        if (!last) return;
        if (q.epoch >= last.time + g) {
          // Nouvelle bougie alignée sur la précédente
          const bar: Bar = {
            time: (last.time + g) as UTCTimestamp,
            open: q.quote,
            high: q.quote,
            low: q.quote,
            close: q.quote,
          };
          lastBarRef.current = bar;
          series.update(bar);
        } else if (q.epoch >= last.time) {
          // Mise à jour de la bougie courante
          const bar: Bar = {
            time: last.time,
            open: last.open,
            high: Math.max(last.high, q.quote),
            low: Math.min(last.low, q.quote),
            close: q.quote,
          };
          lastBarRef.current = bar;
          series.update(bar);
        }
      } catch {
        /* événement mal formé : ignoré */
      }
    };

    es.addEventListener("quote", onQuoteEvent as EventListener);
    es.onerror = () => {
      /* EventSource retente automatiquement */
    };

    return () => {
      es.close();
    };
  }, [symbol]);

  return (
    <div className="relative w-full h-full" data-testid="deriv-candle-chart">
      <div ref={containerRef} className="w-full h-full" />
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="h-4 w-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            Chargement…
          </div>
        </div>
      )}
      {error && !loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 px-6 text-center">
          <p className="text-sm text-red-500">{error}</p>
          <button
            onClick={() => setRetryCount((c) => c + 1)}
            className="text-xs text-primary underline underline-offset-2"
          >
            Réessayer
          </button>
        </div>
      )}
    </div>
  );
}
