"use client";

import { ExternalLink, Maximize2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/stores/app-store";

// ─── Graphique officiel Deriv intégré ───
// charts.deriv.com/deriv est hébergé par Deriv lui-même : aucun token,
// aucun relais serveur, aucune dépendance à notre chaîne de sources.
// Il répond là où DONCIEL CHART PRO ne peut pas se connecter (réseau
// local qui filtre le WS, egress datacenter bloqué par Cloudflare…).
// Intégrabilité vérifiée : pas de X-Frame-Options / frame-ancestors.

export const DERIV_OFFICIAL_CHART_URL = "https://charts.deriv.com/deriv";

export function DerivOfficialChart() {
  const { language } = useAppStore();
  const fr = language !== "en";

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {fr
            ? "Graphique officiel Deriv — servi directement par Deriv, indépendant des relais de l'application."
            : "Official Deriv chart — served directly by Deriv, independent of the app's relays."}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <a
              href={DERIV_OFFICIAL_CHART_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5"
            >
              <Maximize2 className="h-4 w-4" aria-hidden />
              {fr ? "Plein écran" : "Fullscreen"}
            </a>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <a
              href={DERIV_OFFICIAL_CHART_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5"
            >
              <ExternalLink className="h-4 w-4" aria-hidden />
              {fr ? "Nouvel onglet" : "New tab"}
            </a>
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <iframe
            src={DERIV_OFFICIAL_CHART_URL}
            title={fr ? "Graphique officiel Deriv" : "Official Deriv chart"}
            loading="lazy"
            allow="fullscreen"
            referrerPolicy="no-referrer-when-downgrade"
            className="w-full border-0"
            style={{ height: "clamp(480px, calc(100dvh - 240px), 960px)" }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
