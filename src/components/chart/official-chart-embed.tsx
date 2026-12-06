"use client";

import { ExternalLink, Maximize2 } from "lucide-react";
import { useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/stores/app-store";

// ─── Embed « graphique officiel » (Deriv, Weltrade…) ───
// La page est hébergée par le broker lui-même : aucun token, aucun
// relais serveur, aucune dépendance aux sources de données de l'app.
// « Plein écran » passe l'iframe en plein écran DANS l'application
// (Fullscreen API) : on reste sur le même graphique — les pages
// chart des brokers redirigent souvent vers leur application quand
// elles sont ouvertes hors iframe, ce lien ne navigue donc pas.

interface OfficialChartEmbedProps {
  url: string;
  /** Ouvre un nouvel onglet sur cette URL (page rendue hors iframe). */
  allowNewTab: boolean;
  descriptionFr: string;
  descriptionEn: string;
}

export function OfficialChartEmbed({
  url,
  allowNewTab,
  descriptionFr,
  descriptionEn,
}: OfficialChartEmbedProps) {
  const { language } = useAppStore();
  const fr = language !== "en";
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const enterFullscreen = () => {
    const frame = frameRef.current;
    // Plein écran réel de l'iframe (même graphique) ; repli : nouvel
    // onglet si le navigateur refuse la Fullscreen API (iOS Safari).
    if (frame && document.fullscreenEnabled && frame.requestFullscreen) {
      frame.requestFullscreen().catch(() => window.open(url, "_blank", "noopener"));
    } else {
      window.open(url, "_blank", "noopener");
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground max-w-xl">{fr ? descriptionFr : descriptionEn}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={enterFullscreen}>
            <Maximize2 className="h-4 w-4" aria-hidden />
            {fr ? "Plein écran" : "Fullscreen"}
          </Button>
          {allowNewTab && (
            <Button variant="ghost" size="sm" asChild>
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5">
                <ExternalLink className="h-4 w-4" aria-hidden />
                {fr ? "Nouvel onglet" : "New tab"}
              </a>
            </Button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <iframe
            ref={frameRef}
            src={url}
            title={fr ? descriptionFr : descriptionEn}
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
