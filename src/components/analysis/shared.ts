"use client";

// ─── Helpers partagés du module Analyse (Phase 2) ───

export interface WatchItem {
  id: string;
  symbol: string;
  displayName: string;
  source: string;
  order: number;
}

export interface LiveQuote {
  quote: number;
  epoch: number;
  pipSize?: number;
}

/** Formate une cotation selon la précision Deriv (pipSize) ou une estimation. */
export function formatQuote(q: LiveQuote | undefined): string {
  if (!q || !Number.isFinite(q.quote)) return "—";
  let decimals: number;
  if (q.pipSize && q.pipSize > 0) {
    decimals = Math.max(0, Math.min(8, Math.round(-Math.log10(q.pipSize))));
  } else {
    decimals = q.quote >= 100 ? 2 : q.quote >= 10 ? 3 : 5;
  }
  return q.quote.toLocaleString("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Pastille de couleur par catégorie d'actif. */
export const MARKET_DOT: Record<string, string> = {
  forex: "bg-emerald-500",
  crypto: "bg-amber-500",
  synthetic: "bg-violet-500",
  tv: "bg-rose-400",
};

export const MARKET_LABEL_KEY: Record<string, string> = {
  forex: "brokerMarketForex",
  cryptocurrency: "brokerMarketCrypto",
  synthetic_index: "brokerMarketSynthetic",
  tradingview: "analysisChartTradingview",
};
