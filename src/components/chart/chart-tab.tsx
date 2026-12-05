"use client";

// ─── DONCIEL CHART PRO — Onglet graphique avancé ───────────────────────────
// Placeholder initial (Phase 2) : l'implémentation complète est en cours
// de développement sur la branche feature/donciel-chart-pro.

import { useAppStore } from "@/stores/app-store";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CandlestickChart } from "lucide-react";

export function ChartTab() {
  const language = useAppStore((s) => s.language);
  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
          <CandlestickChart className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-bold">DONCIEL CHART</h1>
          <p className="text-sm text-muted-foreground">
            {language === "fr"
              ? "Espace d'analyse technique avancée — développement en cours."
              : "Advanced technical analysis workspace — under development."}
          </p>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{language === "fr" ? "Bientôt disponible" : "Coming soon"}</CardTitle>
          <CardDescription>
            {language === "fr"
              ? "Graphique professionnel (chandeliers, indicateurs, outils de dessin, navigation historique) intégré à DONCIEL TM."
              : "Professional chart (candles, indicators, drawing tools, historical navigation) integrated into DONCIEL TM."}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {language === "fr"
            ? "Les fonctionnalités sont ajoutées phase par phase avec des tests à chaque étape."
            : "Features are added phase by phase with tests at every step."}
        </CardContent>
      </Card>
    </div>
  );
}
