"use client";

import { OfficialChartEmbed } from "./official-chart-embed";

export const DERIV_OFFICIAL_CHART_URL = "https://charts.deriv.com/deriv";

// ─── Graphique officiel Deriv intégré ───
// L'iframe affiche la charte chart.deriv.com ; « Plein écran » reste
// sur ce même graphique (Fullscreen API). Pas de bouton « nouvel
// onglet » : ouverte hors iframe, cette page redirige vers
// l'application Deriv (comportement constaté chez le broker).
export function DerivOfficialChart() {
  return (
    <OfficialChartEmbed
      url={DERIV_OFFICIAL_CHART_URL}
      allowNewTab={false}
      descriptionFr="Graphique officiel Deriv — servi directement par Deriv, indépendant des relais de l'application. Choisir un actif dans la recherche du graphique (forex, indices synthétiques, crypto)."
      descriptionEn="Official Deriv chart — served directly by Deriv, independent of the app's relays. Pick an instrument in the chart's own search (forex, synthetic indices, crypto)."
    />
  );
}
