"use client";

import { OfficialChartEmbed } from "./official-chart-embed";
import { useAppStore } from "@/stores/app-store";

// ─── Chart TradingView officiel intégré ───
// La page fr.tradingview.com/chart refuse l'intégration (CSP
// frame-ancestors 'none', constaté) : on utilise le widget officiel
// « Advanced Chart » de TradingView (s.tradingview.com/widgetembed),
// conçu pour l'intégration — même moteur, mêmes outils (actifs,
// indicateurs, dessins), aucune clé requise. L'actif se choisit
// directement dans le widget (recherche intégrée).

export function tradingViewWidgetUrl(locale: "fr" | "en"): string {
  const params = new URLSearchParams({
    symbol: "OANDA:XAUUSD",
    interval: "60",
    theme: "light",
    style: "1",
    locale,
    allow_symbol_change: "1",
    withdateranges: "1",
    hide_side_toolbar: "0",
  });
  return `https://s.tradingview.com/widgetembed/?${params}`;
}

export function TradingViewChart() {
  const language = useAppStore((s) => s.language);
  const locale = language === "en" ? "en" : "fr";
  return (
    <OfficialChartEmbed
      url={tradingViewWidgetUrl(locale)}
      allowNewTab={true}
      descriptionFr="Charte officielle TradingView — choisissez l'actif dans la recherche du graphique (forex, or, crypto, indices), ajoutez vos indicateurs et vos dessins directement dans le widget."
      descriptionEn="Official TradingView chart — pick the instrument in the chart's own search (forex, gold, crypto, indices), add indicators and drawings directly in the widget."
    />
  );
}
