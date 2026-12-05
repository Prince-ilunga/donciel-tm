"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — panneau inférieur : liste des indicateurs actifs
// (activer/désactiver, paramètres, couleur, pane), liste des dessins
// (masquer, verrouiller, supprimer), alertes (création + historique).
// ═════════════════════════════════════════════════════════════

import { useState } from 'react';
import {
  Trash2, Lock, Unlock, Eye, EyeOff, SlidersHorizontal, Plus, Bell,
  ChevronDown, FlaskConical, History, Info, Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useAppStore } from '@/stores/app-store';
import { useChartStore } from '@/stores/chart-store';
import { getIndicatorDef, defaultParams } from '@/lib/chart/indicators';
import { tfBySeconds } from '@/lib/chart/timeframes';
import type { Drawing, IndicatorInstance } from '@/lib/chart/types';
import type { ChartAlertItem } from './chart-canvas';

interface BottomPanelProps {
  alerts: ChartAlertItem[];
  onCreateAlert: () => void;
  onToggleAlert: (id: string, active: boolean) => void;
  onDeleteAlert: (id: string) => void;
  onOpenLab: () => void;
}

const ALERT_TYPE_LABELS: Record<string, { fr: string; en: string }> = {
  price_above: { fr: 'Prix ≥', en: 'Price ≥' },
  price_below: { fr: 'Prix ≤', en: 'Price ≤' },
  price_cross_up: { fr: 'Prix croise au-dessus de', en: 'Price crosses above' },
  price_cross_down: { fr: 'Prix croise en-dessous de', en: 'Price crosses below' },
  rsi_above: { fr: 'RSI ≥', en: 'RSI ≥' },
  rsi_below: { fr: 'RSI ≤', en: 'RSI ≤' },
  ema_cross_up: { fr: 'EMA croise au-dessus de', en: 'EMA crosses above' },
  ema_cross_down: { fr: 'EMA croise en-dessous de', en: 'EMA crosses below' },
  macd_cross_up: { fr: 'Croisement MACD haussier', en: 'Bullish MACD cross' },
  macd_cross_down: { fr: 'Croisement MACD baissier', en: 'Bearish MACD cross' },
};

const EMPTY_DRAWINGS: Drawing[] = [];

export function ChartBottomPanel({ alerts, onCreateAlert, onToggleAlert, onDeleteAlert, onOpenLab }: BottomPanelProps) {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const tab = useChartStore((s) => s.bottomPanel);
  const setTab = useChartStore((s) => s.setBottomPanel);
  const symbol = useChartStore((s) => s.symbol);
  // Sélecteur stable : jamais de nouveau tableau par render (useSyncExternalStore).
  const drawingsMap = useChartStore((s) => s.drawings);
  const drawings = drawingsMap[symbol] ?? EMPTY_DRAWINGS;
  const indicators = useChartStore((s) => s.indicators);
  const customIndicators = useChartStore((s) => s.customIndicators);
  const updateIndicator = useChartStore((s) => s.updateIndicator);
  const removeIndicator = useChartStore((s) => s.removeIndicator);
  const patchDrawing = useChartStore((s) => s.patchDrawing);
  const removeDrawing = useChartStore((s) => s.removeDrawing);
  const selectDrawing = useChartStore((s) => s.selectDrawing);
  const selectedDrawingId = useChartStore((s) => s.selectedDrawingId);

  const TABS: Array<{ id: NonNullable<typeof tab>; label: string }> = [
    { id: 'indicators', label: lang === 'fr' ? `Indicateurs (${indicators.length})` : `Indicators (${indicators.length})` },
    { id: 'drawings', label: lang === 'fr' ? `Dessins (${drawings.length})` : `Drawings (${drawings.length})` },
    { id: 'alerts', label: lang === 'fr' ? `Alertes (${alerts.length})` : `Alerts (${alerts.length})` },
    { id: 'info', label: lang === 'fr' ? 'Infos' : 'Info' },
  ];

  return (
    <div className="border-t border-border bg-background" data-testid="chart-bottom-panel">
      <div className="flex items-center gap-1 px-2 border-b border-border/60">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-2.5 py-1.5 text-xs font-medium transition-colors border-b-2 ${
              tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
        <div className="flex-1" />
        <button
          onClick={() => setTab('none')}
          className="px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          title={lang === 'fr' ? 'Masquer le panneau' : 'Hide panel'}
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      <ScrollArea className="h-44">
        {tab === 'indicators' && (
          <div className="p-2 space-y-1.5">
            {indicators.length === 0 && (
              <p className="text-xs text-muted-foreground px-1 py-2">
                {lang === 'fr'
                  ? 'Aucun indicateur actif — ajoutez-en depuis la barre d\'outils.'
                  : 'No active indicator — add some from the toolbar.'}
              </p>
            )}
            {indicators.map((inst) => (
              <IndicatorRow
                key={inst.uid}
                inst={inst}
                lang={lang}
                customIndicators={customIndicators}
                onToggle={(enabled) => updateIndicator(inst.uid, { enabled })}
                onRemove={() => removeIndicator(inst.uid)}
                onPatch={(patch) => updateIndicator(inst.uid, patch)}
              />
            ))}
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onOpenLab}>
              <FlaskConical className="w-3 h-3 mr-1" />
              {lang === 'fr' ? 'Créer un indicateur (LAB)' : 'Create indicator (LAB)'}
            </Button>
          </div>
        )}

        {tab === 'drawings' && (
          <div className="p-2 space-y-1">
            {drawings.length === 0 && (
              <p className="text-xs text-muted-foreground px-1 py-2">
                {lang === 'fr'
                  ? 'Aucun dessin sur cet actif — choisissez un outil dans la barre puis cliquez sur la charte.'
                  : 'No drawing on this symbol — pick a tool then click on the chart.'}
              </p>
            )}
            {drawings.map((d: Drawing) => (
              <div
                key={d.id}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors ${
                  selectedDrawingId === d.id ? 'bg-accent' : 'hover:bg-accent/60'
                }`}
                onClick={() => selectDrawing(d.id)}
              >
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: d.style.color }} />
                <span className="flex-1 truncate">{drawingLabel(d, lang)}</span>
                <button
                  onClick={(e) => { e.stopPropagation(); patchDrawing(symbol, d.id, { hidden: !d.hidden }); }}
                  className="p-1 text-muted-foreground hover:text-foreground"
                  title={d.hidden ? (lang === 'fr' ? 'Afficher' : 'Show') : (lang === 'fr' ? 'Masquer' : 'Hide')}
                >
                  {d.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); patchDrawing(symbol, d.id, { locked: !d.locked }); }}
                  className="p-1 text-muted-foreground hover:text-foreground"
                  title={d.locked ? (lang === 'fr' ? 'Déverrouiller' : 'Unlock') : (lang === 'fr' ? 'Verrouiller' : 'Lock')}
                >
                  {d.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); removeDrawing(symbol, d.id); }}
                  className="p-1 text-muted-foreground hover:text-red-500"
                  title={lang === 'fr' ? 'Supprimer' : 'Delete'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'alerts' && (
          <div className="p-2 space-y-1.5">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onCreateAlert}>
                <Plus className="w-3 h-3 mr-1" />
                {lang === 'fr' ? 'Nouvelle alerte' : 'New alert'}
              </Button>
              <span className="text-[10px] text-muted-foreground">
                {lang === 'fr'
                  ? 'Actives tant que l\'application est ouverte. Historique persistant.'
                  : 'Active while the app is open. Trigger history persisted.'}
              </span>
            </div>
            {alerts.map((a) => (
              <AlertRow
                key={a.id}
                alert={a}
                lang={lang}
                onToggle={(active) => onToggleAlert(a.id, active)}
                onDelete={() => onDeleteAlert(a.id)}
              />
            ))}
            {alerts.length === 0 && (
              <p className="text-xs text-muted-foreground px-1 py-2">
                {lang === 'fr' ? 'Aucune alerte configurée.' : 'No alert configured.'}
              </p>
            )}
          </div>
        )}

        {tab === 'info' && <InfoTab lang={lang} />}
      </ScrollArea>
    </div>
  );
}

// ─── Ligne d'indicateur avec édition des paramètres ─────────

function IndicatorRow({
  inst, lang, customIndicators, onToggle, onRemove, onPatch,
}: {
  inst: IndicatorInstance;
  lang: 'fr' | 'en';
  customIndicators: Array<{ id: string; name: string; version: number }>;
  onToggle: (enabled: boolean) => void;
  onRemove: () => void;
  onPatch: (patch: Partial<IndicatorInstance>) => void;
}) {
  const [open, setOpen] = useState(false);
  const def = inst.custom ? undefined : getIndicatorDef(inst.type);
  const custom = inst.custom ? customIndicators.find((c) => c.id === inst.type) : undefined;
  const name = def?.name ?? custom?.name ?? inst.type;
  const params = def?.params ?? [];
  const values = { ...(def ? defaultParams(def) : {}), ...inst.params };

  return (
    <div className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-accent/60">
      <Switch checked={inst.enabled} onCheckedChange={onToggle} className="scale-90" />
      <span className="flex-1 truncate">{name}</span>
      {inst.custom && <Badge variant="outline" className="text-[9px] h-4">LAB v{custom?.version ?? 1}</Badge>}
      {!inst.custom && <Badge variant="secondary" className="text-[9px] h-4">{def?.overlay ? 'overlay' : 'pane'}</Badge>}
      {params.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button className="p-1 text-muted-foreground hover:text-foreground" title={lang === 'fr' ? 'Paramètres' : 'Settings'}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-60 p-3" align="end">
            <p className="text-xs font-semibold mb-2">{name}</p>
            <div className="space-y-2">
              {params.map((p) => (
                <div key={p.key} className="flex items-center justify-between gap-2">
                  <label className="text-xs text-muted-foreground flex-1">{p.label}</label>
                  {p.type === 'number' ? (
                    <Input
                      type="number"
                      className="h-7 w-24 text-xs"
                      value={String(values[p.key] ?? p.default)}
                      min={p.min}
                      max={p.max}
                      step={p.step ?? 1}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) onPatch({ params: { ...values, [p.key]: v } });
                      }}
                    />
                  ) : (
                    <input
                      type="color"
                      className="h-7 w-10 rounded border border-border bg-transparent cursor-pointer"
                      value={String(values[p.key] ?? p.default)}
                      onChange={(e) => onPatch({ params: { ...values, [p.key]: e.target.value } })}
                    />
                  )}
                </div>
              ))}
              {def && !def.overlay && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                  <label className="text-xs text-muted-foreground">{lang === 'fr' ? 'Panneau séparé' : 'Separate pane'}</label>
                  <Switch
                    checked={inst.pane > 0}
                    onCheckedChange={(v) => onPatch({ pane: v ? 1 : 0 })}
                  />
                </div>
              )}
            </div>
          </PopoverContent>
        </Popover>
      )}
      <button onClick={onRemove} className="p-1 text-muted-foreground hover:text-red-500" title={lang === 'fr' ? 'Retirer' : 'Remove'}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ─── Ligne d'alerte ─────────────────────────────────────────

function AlertRow({ alert, lang, onToggle, onDelete }: { alert: ChartAlertItem; lang: 'fr' | 'en'; onToggle: (v: boolean) => void; onDelete: () => void }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const cond = ALERT_TYPE_LABELS[alert.condition.type] ?? { fr: alert.condition.type, en: alert.condition.type };
  const tf = tfBySeconds(alert.timeframe)?.label ?? `${alert.timeframe}s`;
  const history = alert.triggerHistory ?? [];

  return (
    <div className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-accent/60">
      <Switch checked={alert.active} onCheckedChange={onToggle} className="scale-90" />
      <div className="flex-1 min-w-0">
        <div className="truncate font-medium leading-tight">{alert.name}</div>
        <div className="text-[10px] text-muted-foreground">
          {alert.symbol} · {tf} · {lang === 'fr' ? cond.fr : cond.en} {alert.condition.value}
          {alert.condition.period ? ` (période ${alert.condition.period})` : ''}
        </div>
      </div>
      <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
        <PopoverTrigger asChild>
          <button className="p-1 text-muted-foreground hover:text-foreground" title={lang === 'fr' ? 'Historique' : 'History'}>
            <History className="w-3.5 h-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-2" align="end">
          <p className="text-xs font-semibold mb-1.5">{lang === 'fr' ? 'Déclenchements' : 'Triggers'}</p>
          {history.length === 0 ? (
            <p className="text-[10px] text-muted-foreground">
              {lang === 'fr' ? 'Aucun déclenchement enregistré sur cette session.' : 'No trigger recorded in this session.'}
            </p>
          ) : (
            history.slice(-8).reverse().map((h) => (
              <div key={h.at} className="text-[10px] font-mono text-muted-foreground py-0.5">
                {new Date(h.at).toLocaleString()} · {h.price}
              </div>
            ))
          )}
        </PopoverContent>
      </Popover>
      <button onClick={onDelete} className="p-1 text-muted-foreground hover:text-red-500" title={lang === 'fr' ? 'Supprimer' : 'Delete'}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ─── Onglet infos ───────────────────────────────────────────

function InfoTab({ lang }: { lang: 'fr' | 'en' }) {
  const symbol = useChartStore((s) => s.symbol);
  const symbolName = useChartStore((s) => s.symbolName);
  const timeframe = useChartStore((s) => s.timeframe);
  const chartType = useChartStore((s) => s.chartType);
  return (
    <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
      <div className="rounded-md border border-border p-2">
        <p className="text-muted-foreground">{lang === 'fr' ? 'Actif' : 'Symbol'}</p>
        <p className="font-semibold mt-0.5">{symbolName} <span className="text-muted-foreground font-normal">({symbol})</span></p>
      </div>
      <div className="rounded-md border border-border p-2">
        <p className="text-muted-foreground">{lang === 'fr' ? 'Unité de temps' : 'Timeframe'}</p>
        <p className="font-semibold mt-0.5">{tfBySeconds(timeframe)?.label ?? `${timeframe}s`}</p>
      </div>
      <div className="rounded-md border border-border p-2">
        <p className="text-muted-foreground">{lang === 'fr' ? 'Type' : 'Type'}</p>
        <p className="font-semibold mt-0.5">{chartType}</p>
      </div>
      <div className="rounded-md border border-border p-2">
        <p className="text-muted-foreground">{lang === 'fr' ? 'Source de données' : 'Data source'}</p>
        <p className="font-semibold mt-0.5">Deriv API</p>
      </div>
      <div className="col-span-2 md:col-span-4 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 flex items-start gap-2">
        <Info className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          {lang === 'fr'
            ? 'Données publiques Deriv (ticks_history). La profondeur historique dépend de la rétention du fournisseur — les périodes indisponibles ne sont jamais simulées.'
            : 'Public Deriv data (ticks_history). History depth depends on provider retention — unavailable periods are never simulated.'}
        </p>
      </div>
    </div>
  );
}

function drawingLabel(d: Drawing, lang: 'fr' | 'en'): string {
  const labels: Record<string, { fr: string; en: string }> = {
    hline: { fr: 'Ligne horizontale', en: 'Horizontal line' },
    vline: { fr: 'Ligne verticale', en: 'Vertical line' },
    trend: { fr: 'Tendance', en: 'Trend line' },
    ray: { fr: 'Rayon', en: 'Ray' },
    extended: { fr: 'Ligne étendue', en: 'Extended line' },
    rect: { fr: 'Rectangle', en: 'Rectangle' },
    zone: { fr: 'Zone S/R', en: 'S/R zone' },
    'price-range': { fr: 'Range de prix', en: 'Price range' },
    'date-range': { fr: 'Range de dates', en: 'Date range' },
    text: { fr: 'Texte', en: 'Text' },
    fib: { fr: 'Fib retracement', en: 'Fib retracement' },
    'fib-ext': { fr: 'Fib extension', en: 'Fib extension' },
    channel: { fr: 'Canal parallèle', en: 'Parallel channel' },
    'trend-channel': { fr: 'Canal de tendance', en: 'Trend channel' },
    'position-long': { fr: 'Position LONG', en: 'Long position' },
    'position-short': { fr: 'Position SHORT', en: 'Short position' },
  };
  const base = labels[d.tool]?.[lang] ?? d.tool;
  return d.style.text ? `${base} — ${d.style.text}` : base;
}

// Exports utilitaires réutilisés par chart-tab
export { Loader2, Bell };
