"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — onglet principal.
// Assemble : toolbar, canvas LWC, watchlist, panneau inférieur,
// INDICATOR LAB, alertes, workspaces. Responsive (drawer mobile,
// watchlist repliable, mode plein écran).
// ═════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from 'react';
import { List } from 'lucide-react';
import { ChartCanvas, type ChartCanvasHandle, type ChartAlertItem } from './chart-canvas';
import { ChartToolbar, refreshWorkspaces } from './chart-toolbar';
import { WatchlistPanel } from './watchlist-panel';
import { ChartBottomPanel } from './chart-bottom-panel';
import { IndicatorLab } from './indicator-lab';
import { AlertDialog } from './alert-dialog';
import { useAppStore } from '@/stores/app-store';
import { useChartStore } from '@/stores/chart-store';
import type { ChartAlertTrigger } from '@/lib/chart/types';

export function ChartTab() {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const showWatchlist = useChartStore((s) => s.showWatchlist);
  const setShowWatchlist = useChartStore((s) => s.setShowWatchlist);
  const bottomPanel = useChartStore((s) => s.bottomPanel);
  const fullscreen = useChartStore((s) => s.fullscreen);
  const setFullscreen = useChartStore((s) => s.setFullscreen);

  const canvasRef = useRef<ChartCanvasHandle | null>(null);
  const [labOpen, setLabOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [alerts, setAlerts] = useState<ChartAlertItem[]>([]);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [mobileWatchlist, setMobileWatchlist] = useState(false);

  // ─── Chargements initiaux ────────────────────────────────────

  const loadAlerts = useCallback(() => {
    fetch('/api/chart/alerts')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => {
        setAlerts(
          (data.alerts ?? []).map((a: {
            id: string; name: string; symbol: string; timeframe: number; active: boolean;
            condition: ChartAlertItem['condition']; lastTriggeredAt?: string | null;
            triggerHistory?: ChartAlertItem['triggerHistory'];
          }) => ({
            id: a.id, name: a.name, symbol: a.symbol, timeframe: a.timeframe,
            active: a.active, condition: a.condition, lastTriggeredAt: a.lastTriggeredAt,
            triggerHistory: a.triggerHistory,
          }))
        );
      })
      .catch(() => setAlerts([]));
  }, []);

  useEffect(() => {
    loadAlerts();
    void refreshWorkspaces();
  }, [loadAlerts]);

  // Raccourcis clavier : Ctrl+Z / Ctrl+Shift+Z (dessins).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        useChartStore.getState().undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        useChartStore.getState().redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ─── Alertes : actions ───────────────────────────────────────

  const handleToggleAlert = (id: string, active: boolean) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, active } : a)));
    void fetch(`/api/chart/alerts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    }).catch(() => {});
  };

  const handleDeleteAlert = (id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
    void fetch(`/api/chart/alerts/${id}`, { method: 'DELETE' }).catch(() => {});
  };

  const handleAlertTriggered = useCallback((id: string, _trigger: ChartAlertTrigger) => {
    void id; void _trigger;
    // L'historique est persisté côté serveur via PATCH (canvas) ; on
    // rafraîchit la liste en arrière-plan pour l'affichage.
    loadAlerts();
  }, [loadAlerts]);

  // Charge les codes des indicateurs personnalisés au montage — nécessaire
  // pour rendre les instances restaurées depuis un workspace sans ouvrir le LAB.
  useEffect(() => {
    fetch('/api/chart/indicators')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => {
        useChartStore.getState().setCustomIndicators(
          (data.indicators ?? []).map((i: { id: string; name: string; code: string; version: number; updatedAt: string }) => ({
            id: i.id, name: i.name, code: i.code, version: i.version, updatedAt: i.updatedAt,
          }))
        );
      })
      .catch(() => { /* hors ligne : les customs ne se rendent pas cette session */ });
  }, []);

  const toggleFullscreen = () => setFullscreen(!fullscreen);

  return (
    <div
      className={`flex flex-col overflow-hidden bg-background ${fullscreen ? 'fixed inset-0 z-[70]' : 'h-full'}`}
      data-testid="donciel-chart-tab"
    >
      <ChartToolbar
        onOpenLab={() => setLabOpen(true)}
        onCreateAlert={() => setAlertOpen(true)}
        onToggleFullscreen={toggleFullscreen}
        fullscreen={fullscreen}
        onCapture={() => canvasRef.current?.capture()}
        canvasApiRef={canvasRef}
      />

      <div className="flex-1 min-h-0 flex">
        {/* Zone charte + panneau inférieur */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-[280px] relative">
            <ChartCanvas
              ref={canvasRef}
              className="absolute inset-0"
              alerts={alerts}
              onTick={(price) => setLivePrice(price)}
              onAlertTriggered={handleAlertTriggered}
            />
            {/* Bouton watchlist mobile */}
            <button
              onClick={() => setMobileWatchlist(true)}
              className="lg:hidden absolute bottom-8 left-3 z-20 px-2.5 py-1.5 text-xs font-medium rounded-md bg-primary/90 text-primary-foreground shadow-lg flex items-center gap-1.5"
            >
              <List className="w-3.5 h-3.5" />
              {lang === 'fr' ? 'Actifs' : 'Watchlist'}
            </button>
            {fullscreen && (
              <button
                onClick={toggleFullscreen}
                className="absolute top-2 left-1/2 -translate-x-1/2 z-20 px-3 py-1 text-xs rounded-full bg-background border border-border text-muted-foreground hover:text-foreground"
              >
                {lang === 'fr' ? 'Quitter le plein écran (Esc)' : 'Exit fullscreen (Esc)'}
              </button>
            )}
          </div>
          {bottomPanel !== 'none' && (
            <ChartBottomPanel
              alerts={alerts}
              onCreateAlert={() => setAlertOpen(true)}
              onToggleAlert={handleToggleAlert}
              onDeleteAlert={handleDeleteAlert}
              onOpenLab={() => setLabOpen(true)}
            />
          )}
        </div>

        {/* Watchlist desktop */}
        {showWatchlist && (
          <div className="hidden lg:block w-60 shrink-0">
            <WatchlistPanel onClose={() => setShowWatchlist(false)} />
          </div>
        )}
      </div>

      {/* Watchlist mobile (drawer overlay) */}
      {mobileWatchlist && (
        <div className="lg:hidden fixed inset-0 z-[80] flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileWatchlist(false)} />
          <div className="relative w-72 max-w-[85vw] h-full bg-background shadow-2xl ml-auto">
            <WatchlistPanel onClose={() => setMobileWatchlist(false)} />
          </div>
        </div>
      )}

      {/* Escape = sortie du plein écran */}
      <EscapeHandler onEscape={fullscreen ? () => setFullscreen(false) : undefined} />

      <IndicatorLab open={labOpen} onClose={() => setLabOpen(false)} />
      <AlertDialog
        open={alertOpen}
        onClose={() => setAlertOpen(false)}
        onSaved={(a) => setAlerts((prev) => [a, ...prev])}
        currentPrice={livePrice}
      />
    </div>
  );
}

function EscapeHandler({ onEscape }: { onEscape?: () => void }) {
  useEffect(() => {
    if (!onEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEscape]);
  return null;
}
