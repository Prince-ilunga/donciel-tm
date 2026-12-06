"use client";

import { OfficialChartEmbed } from "./official-chart-embed";

export const WELTRADE_OFFICIAL_CHART_URL = "https://www.weltrade.com/fr/tools/charts/";

// ─── Graphique officiel Weltrade intégré ───
// Page d'outils Weltrade (charte TradingView embarquée) : aucune
// restriction d'intégration relevée et pas de redirection hors
// iframe — « Plein écran » (Fullscreen API) et « nouvel onglet »
// restent donc sur ce même graphique.
export function WeltradeOfficialChart() {
  return (
    <OfficialChartEmbed
      url={WELTRADE_OFFICIAL_CHART_URL}
      allowNewTab={true}
      descriptionFr="Graphique officiel Weltrade (charte TradingView) — servi directement par Weltrade, indépendant des relais de l'application."
      descriptionEn="Official Weltrade chart (TradingView) — served directly by Weltrade, independent of the app's relays."
    />
  );
}
