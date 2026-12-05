"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — barre d'outils supérieure.
// Instrument · Unités de temps · Type de graphique · Indicateurs ·
// Dessins · Navigation historique · Workspaces · Lab · Alertes.
// ═════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2, Crosshair, Minus, MoveVertical, TrendingUp, ArrowUpRight, ArrowRight,
  Square, Ruler, CalendarRange, Type, Percent, Sigma, Layers, LineChart, Frame,
  ArrowUpToLine, ArrowDownToLine, Eraser, Undo2, Redo2, Save, FolderOpen, Plus, Search,
  Bell, Maximize, Minimize, Camera, Trash2, ChevronDown, FlaskConical, CandlestickChart,
  SlidersHorizontal, ChevronRight, Check, Rocket, CircleAlert, Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuSub, DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useChartStore } from '@/stores/chart-store';
import { useAppStore } from '@/stores/app-store';
import { TIMEFRAMES, tfBySeconds } from '@/lib/chart/timeframes';
import { CHART_TYPES, type ChartType, type DrawingTool } from '@/lib/chart/types';
import { INDICATOR_DEFS, defaultParams, getIndicatorDef } from '@/lib/chart/indicators';
import type { BrokerInstrument } from '@/lib/broker/types';

interface ToolbarProps {
  onOpenLab: () => void;
  onCreateAlert: () => void;
  onToggleFullscreen: () => void;
  fullscreen: boolean;
  onCapture: () => void;
  canvasApiRef: React.MutableRefObject<{
    goLive: () => void; zoomIn: () => void; zoomOut: () => void;
    fitContent: () => void; goToTimestamp: (t: number) => void; isAtLive: () => boolean;
  } | null>;
}

interface InstrumentCache {
  instruments: BrokerInstrument[];
  fetchedAt: number;
}
const g = globalThis as unknown as { __doncielInstruments?: InstrumentCache };

const DRAW_TOOLS: Array<{ tool: DrawingTool; icon: typeof Minus; labelFr: string; labelEn: string }> = [
  { tool: 'cursor', icon: MousePointer2, labelFr: 'Curseur / sélection', labelEn: 'Cursor / select' },
  { tool: 'crosshair', icon: Crosshair, labelFr: 'Crosshair', labelEn: 'Crosshair' },
  { tool: 'hline', icon: Minus, labelFr: 'Ligne horizontale', labelEn: 'Horizontal line' },
  { tool: 'vline', icon: MoveVertical, labelFr: 'Ligne verticale', labelEn: 'Vertical line' },
  { tool: 'trend', icon: TrendingUp, labelFr: 'Ligne de tendance', labelEn: 'Trend line' },
  { tool: 'ray', icon: ArrowUpRight, labelFr: 'Rayon', labelEn: 'Ray' },
  { tool: 'extended', icon: ArrowRight, labelFr: 'Ligne étendue', labelEn: 'Extended line' },
  { tool: 'rect', icon: Square, labelFr: 'Rectangle', labelEn: 'Rectangle' },
  { tool: 'zone', icon: Frame, labelFr: 'Zone S/R', labelEn: 'S/R zone' },
  { tool: 'price-range', icon: Ruler, labelFr: 'Range de prix', labelEn: 'Price range' },
  { tool: 'date-range', icon: CalendarRange, labelFr: 'Range de dates', labelEn: 'Date range' },
  { tool: 'text', icon: Type, labelFr: 'Texte', labelEn: 'Text' },
  { tool: 'fib', icon: Percent, labelFr: 'Fibonacci retracement', labelEn: 'Fib retracement' },
  { tool: 'fib-ext', icon: Sigma, labelFr: 'Fibonacci extension', labelEn: 'Fib extension' },
  { tool: 'channel', icon: Layers, labelFr: 'Canal parallèle', labelEn: 'Parallel channel' },
  { tool: 'trend-channel', icon: LineChart, labelFr: 'Canal de tendance', labelEn: 'Trend channel' },
  { tool: 'position-long', icon: ArrowUpToLine, labelFr: 'Position LONG (mesure)', labelEn: 'Long position' },
  { tool: 'position-short', icon: ArrowDownToLine, labelFr: 'Position SHORT (mesure)', labelEn: 'Short position' },
];

export function ChartToolbar({ onOpenLab, onCreateAlert, onToggleFullscreen, fullscreen, onCapture, canvasApiRef }: ToolbarProps) {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const symbol = useChartStore((s) => s.symbol);
  const symbolName = useChartStore((s) => s.symbolName);
  const setSymbol = useChartStore((s) => s.setSymbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const setTimeframe = useChartStore((s) => s.setTimeframe);
  const chartType = useChartStore((s) => s.chartType);
  const setChartType = useChartStore((s) => s.setChartType);
  const indicators = useChartStore((s) => s.indicators);
  const addIndicator = useChartStore((s) => s.addIndicator);
  const removeIndicator = useChartStore((s) => s.removeIndicator);
  const hasVolume = useChartStore((s) => s.hasVolume);
  const activeTool = useChartStore((s) => s.activeTool);
  const setTool = useChartStore((s) => s.setTool);
  const undo = useChartStore((s) => s.undo);
  const redo = useChartStore((s) => s.redo);
  const clearDrawings = useChartStore((s) => s.clearDrawingsForSymbol);
  const setBottomPanel = useChartStore((s) => s.setBottomPanel);
  const customIndicators = useChartStore((s) => s.customIndicators);

  // Instruments
  const [instruments, setInstruments] = useState<BrokerInstrument[]>([]);
  const [instLoading, setInstLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    const cached = g.__doncielInstruments;
    const now = Date.now();
    if (cached && now - cached.fetchedAt < 5 * 60 * 1000) {
      setInstruments(cached.instruments);
      setInstLoading(false);
      return;
    }
    fetch('/api/broker/instruments')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => {
        const list: BrokerInstrument[] = data.instruments ?? [];
        g.__doncielInstruments = { instruments: list, fetchedAt: now };
        setInstruments(list);
      })
      .catch(() => setInstruments([]))
      .finally(() => setInstLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return instruments.slice(0, 200);
    return instruments
      .filter((i) => i.symbol.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q))
      .slice(0, 100);
  }, [instruments, query]);

  const addBuiltin = (defId: string) => {
    const def = getIndicatorDef(defId);
    if (!def) return;
    const dupCount = indicators.filter((i) => i.type === defId && !i.custom).length;
    addIndicator({
      uid: `ind-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: defId,
      params: defaultParams(def),
      enabled: true,
      pane: def.overlay ? 0 : 1 + indicators.length,
    });
    void dupCount;
    setBottomPanel('indicators');
  };

  const addCustom = (id: string) => {
    addIndicator({
      uid: `ind-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: id,
      custom: true,
      params: {},
      enabled: true,
      pane: 1 + indicators.length,
    });
  };

  const tfr = tfBySeconds(timeframe);

  return (
    <div className="border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="flex items-center gap-1.5 px-2 py-1.5 overflow-x-auto lg:overflow-visible">
        {/* ─── Instrument ─── */}
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 font-semibold shrink-0" data-testid="symbol-picker">
              <span className="text-xs text-muted-foreground">{lang === 'fr' ? 'Actif' : 'Symbol'}</span>
              <span>{symbolName || symbol}</span>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-0" align="start">
            <div className="p-2 border-b border-border">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
                <Input
                  autoFocus
                  placeholder={lang === 'fr' ? 'Rechercher (XAU, BTC, Volatility…)' : 'Search (XAU, BTC, Volatility…)'}
                  className="h-8 pl-8 text-sm"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
            <ScrollArea className="h-72">
              {instLoading && (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> {lang === 'fr' ? 'Chargement des actifs…' : 'Loading symbols…'}
                </div>
              )}
              <div className="py-1">
                {filtered.map((i) => (
                  <button
                    key={i.symbol}
                    onClick={() => { setSymbol(i.symbol, i.displayName); setPickerOpen(false); setQuery(''); }}
                    className={`w-full flex items-center justify-between px-3 py-1.5 text-sm hover:bg-accent transition-colors text-left ${i.symbol === symbol ? 'bg-accent' : ''}`}
                  >
                    <span className="font-medium truncate">{i.displayName}</span>
                    <span className="flex items-center gap-1.5 shrink-0 ml-2">
                      <Badge variant="secondary" className="text-[10px] px-1 py-0 h-4">{i.marketName?.slice(0, 14) || i.market}</Badge>
                      {!i.isOpen && <span className="w-1.5 h-1.5 rounded-full bg-red-500" title={lang === 'fr' ? 'Marché fermé' : 'Market closed'} />}
                    </span>
                  </button>
                ))}
                {!instLoading && filtered.length === 0 && (
                  <div className="text-xs text-muted-foreground text-center py-6">{lang === 'fr' ? 'Aucun actif' : 'No symbol'}</div>
                )}
              </div>
            </ScrollArea>
          </PopoverContent>
        </Popover>

        <Separator orientation="vertical" className="h-6 shrink-0" />

        {/* ─── Unités de temps ─── */}
        <div className="flex items-center rounded-md border border-border overflow-hidden shrink-0" role="group" aria-label="Timeframes">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              onClick={() => setTimeframe(tf.seconds)}
              className={`px-2 py-1 text-xs font-medium transition-colors ${
                tf.seconds === timeframe
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <Separator orientation="vertical" className="h-6 shrink-0" />

        {/* ─── Type de graphique ─── */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0">
              <CandlestickChart className="w-3.5 h-3.5" />
              <span className="hidden md:inline text-xs">{CHART_TYPES.find((t) => t.id === chartType)?.[lang === 'fr' ? 'labelFr' : 'labelEn'] ?? chartType}</span>
              <ChevronDown className="w-3 h-3 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {CHART_TYPES.map((t) => (
              <DropdownMenuItem
                key={t.id}
                disabled={!t.available}
                onClick={() => setChartType(t.id as ChartType)}
                className="text-sm"
              >
                <span className="flex-1">{lang === 'fr' ? t.labelFr : t.labelEn}</span>
                {!t.available && <Badge variant="outline" className="text-[10px] h-4">{lang === 'fr' ? 'prévu' : 'planned'}</Badge>}
                {t.id === chartType && <Check className="w-3.5 h-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Separator orientation="vertical" className="h-6 shrink-0" />

        {/* ─── Indicateurs ─── */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden md:inline text-xs">{lang === 'fr' ? 'Indicateurs' : 'Indicators'}</span>
              {indicators.length > 0 && <Badge variant="secondary" className="text-[10px] h-4 px-1">{indicators.length}</Badge>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {lang === 'fr' ? 'Indicateurs intégrés' : 'Built-in indicators'}
            </DropdownMenuLabel>
            {INDICATOR_DEFS.filter((d) => !d.needsVolume || hasVolume).map((d) => (
              <DropdownMenuItem key={d.id} onClick={() => addBuiltin(d.id)} className="text-sm">
                <Plus className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="flex-1 truncate">{d.name}</span>
              </DropdownMenuItem>
            ))}
            {INDICATOR_DEFS.some((d) => d.needsVolume) && !hasVolume && (
              <div className="px-3 py-1.5 text-[10px] text-muted-foreground flex items-center gap-1">
                <CircleAlert className="w-3 h-3" />
                {lang === 'fr' ? 'Indicateurs de volume : données sans volume réel.' : 'Volume indicators: no real volume in feed.'}
              </div>
            )}
            {customIndicators.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {lang === 'fr' ? 'Mes indicateurs (LAB)' : 'My indicators (LAB)'}
                </DropdownMenuLabel>
                {customIndicators.map((c) => (
                  <DropdownMenuItem key={c.id} onClick={() => addCustom(c.id)} className="text-sm">
                    <Rocket className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="flex-1 truncate">{c.name}</span>
                    <Badge variant="outline" className="text-[10px] h-4">v{c.version}</Badge>
                  </DropdownMenuItem>
                ))}
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onOpenLab} className="text-sm">
              <FlaskConical className="w-3.5 h-3.5" />
              {lang === 'fr' ? 'Ouvrir le LAB (créer / gérer)' : 'Open LAB (create / manage)'}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setBottomPanel('indicators')} className="text-sm">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {lang === 'fr' ? 'Gérer les indicateurs actifs' : 'Manage active indicators'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Separator orientation="vertical" className="h-6 shrink-0" />

        {/* ─── Outils de dessin ─── */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant={activeTool !== 'cursor' ? 'default' : 'outline'} size="sm" className="h-8 gap-1.5 shrink-0">
              {(() => {
                const ActiveIcon = DRAW_TOOLS.find((t) => t.tool === activeTool)?.icon ?? MousePointer2;
                return <ActiveIcon className="w-3.5 h-3.5" />;
              })()}
              <span className="hidden md:inline text-xs">
                {DRAW_TOOLS.find((t) => t.tool === activeTool)?.[lang === 'fr' ? 'labelFr' : 'labelEn'] ?? (lang === 'fr' ? 'Dessin' : 'Drawing')}
              </span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {lang === 'fr' ? 'Outils de dessin — cliquez sur la charte' : 'Drawing tools — click on the chart'}
            </DropdownMenuLabel>
            {DRAW_TOOLS.map((t) => {
              const Icon = t.icon;
              return (
                <DropdownMenuItem
                  key={t.tool}
                  onClick={() => setTool(t.tool)}
                  className={activeTool === t.tool ? 'bg-accent' : ''}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="text-sm flex-1">{lang === 'fr' ? t.labelFr : t.labelEn}</span>
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => { setTool('cursor'); clearDrawings(symbol); }} className="text-sm text-red-500">
              <Eraser className="w-3.5 h-3.5" />
              {lang === 'fr' ? `Effacer tous les dessins (${symbolName})` : `Clear all drawings (${symbolName})`}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Outils rapides sous forme d'icônes */}
        <div className="hidden lg:flex items-center gap-0.5 shrink-0">
          {(['hline', 'trend', 'fib', 'rect'] as DrawingTool[]).map((tool) => {
            const t = DRAW_TOOLS.find((x) => x.tool === tool)!;
            const Icon = t.icon;
            return (
              <Button
                key={tool}
                variant={activeTool === tool ? 'default' : 'ghost'}
                size="icon"
                className="h-8 w-8"
                onClick={() => setTool(tool)}
                title={lang === 'fr' ? t.labelFr : t.labelEn}
              >
                <Icon className="w-3.5 h-3.5" />
              </Button>
            );
          })}
          <Separator orientation="vertical" className="mx-1 h-6" />
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={undo} title={lang === 'fr' ? 'Annuler (dessins)' : 'Undo (drawings)'}>
            <Undo2 className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={redo} title={lang === 'fr' ? 'Rétablir (dessins)' : 'Redo (drawings)'}>
            <Redo2 className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => canvasApiRef.current?.zoomIn()} title={lang === 'fr' ? 'Zoom + (temps)' : 'Zoom in (time)'}>
            <Plus className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => canvasApiRef.current?.zoomOut()} title={lang === 'fr' ? 'Zoom − (temps)' : 'Zoom out (time)'}>
            <Minus className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => canvasApiRef.current?.fitContent()} title={lang === 'fr' ? 'Ajuster toutes les données' : 'Fit all data'}>
            <Square className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onCapture} title={lang === 'fr' ? 'Capture PNG' : 'PNG screenshot'}>
            <Camera className="w-3.5 h-3.5" />
          </Button>
        </div>
        <Separator orientation="vertical" className="h-6 shrink-0 hidden lg:block" />

        {/* ─── Go to date ─── */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0 text-xs">
              <CalendarRange className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{lang === 'fr' ? 'Aller à la date' : 'Go to date'}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-3" align="start">
            <label className="text-xs text-muted-foreground">{lang === 'fr' ? 'Date et heure (locale)' : 'Date & time (local)'}</label>
            <Input
              type="datetime-local"
              className="h-8 mt-1.5 text-xs"
              onChange={(e) => {
                const ts = new Date(e.target.value).getTime();
                if (Number.isFinite(ts)) canvasApiRef.current?.goToTimestamp(Math.floor(ts / 1000));
              }}
            />
            <p className="text-[10px] text-muted-foreground mt-2">
              {lang === 'fr'
                ? `Déplace la vue vers la bougie correspondante (TF ${tfr?.label ?? ''}).`
                : `Moves the view to the matching candle (TF ${tfr?.label ?? ''}).`}
            </p>
          </PopoverContent>
        </Popover>

        <div className="flex-1 min-w-2" />

        {/* ─── Alertes ─── */}
        <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0 text-xs" onClick={onCreateAlert}>
          <Bell className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">{lang === 'fr' ? 'Alerte' : 'Alert'}</span>
        </Button>

        {/* ─── Workspaces ─── */}
        <WorkspaceMenu lang={lang} />

        {/* ─── LAB ─── */}
        <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0 text-xs border-violet-500/40 text-violet-400 hover:bg-violet-500/10" onClick={onOpenLab}>
          <FlaskConical className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">INDICATOR LAB</span>
        </Button>

        {/* ─── Fullscreen ─── */}
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onToggleFullscreen} title={lang === 'fr' ? (fullscreen ? 'Quitter plein écran' : 'Plein écran') : (fullscreen ? 'Exit fullscreen' : 'Fullscreen')}>
          {fullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
        </Button>
      </div>
    </div>
  );
}

// ─── Menu workspaces ─────────────────────────────────────────

function WorkspaceMenu({ lang }: { lang: 'fr' | 'en' }) {
  const workspaces = useChartStore((s) => s.workspaces);
  const activeWorkspaceId = useChartStore((s) => s.activeWorkspaceId);
  const setActiveWorkspace = useChartStore((s) => s.setActiveWorkspace);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const saveCurrent = async () => {
    const store = useChartStore.getState();
    const name = window.prompt(lang === 'fr' ? 'Nom du workspace :' : 'Workspace name:', 'Mon espace');
    if (!name) return;
    setSaving(true);
    try {
      const payload = {
        symbol: store.symbol,
        timeframe: store.timeframe,
        chartType: store.chartType,
        indicators: store.indicators,
        drawings: store.drawings,
        panelConfig: {
          showWatchlist: store.showWatchlist,
          bottomPanel: store.bottomPanel,
        },
      };
      const res = await fetch('/api/chart/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      await refreshWorkspaces();
      setActiveWorkspace(data.workspace.id);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const load = async (id: string) => {
    try {
      const res = await fetch(`/api/chart/workspaces/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      const w = data.workspace;
      const store = useChartStore.getState();
      store.setSymbol(w.symbol);
      store.setTimeframe(w.timeframe);
      store.setChartType(w.chartType);
      useChartStore.setState({ indicators: Array.isArray(w.indicators) ? w.indicators : [] });
      if (w.drawings && typeof w.drawings === 'object') store.loadDrawings(w.drawings);
      const pc = w.panelConfig ?? {};
      if (typeof pc.showWatchlist === 'boolean') store.setShowWatchlist(pc.showWatchlist);
      if (pc.bottomPanel) store.setBottomPanel(pc.bottomPanel);
      setActiveWorkspace(id);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      alert(e.message);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm(lang === 'fr' ? 'Supprimer ce workspace ?' : 'Delete this workspace?')) return;
    try {
      const res = await fetch(`/api/chart/workspaces/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erreur');
      await refreshWorkspaces();
      setActiveWorkspace(null);
    } catch { alert('Suppression impossible'); }
  };

  const rename = async (id: string, current: string) => {
    const name = window.prompt(lang === 'fr' ? 'Nouveau nom :' : 'New name:', current);
    if (!name || name === current) return;
    try {
      const res = await fetch(`/api/chart/workspaces/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) throw new Error('Erreur');
      await refreshWorkspaces();
    } catch { alert('Renommage impossible'); }
  };

  const duplicate = async (id: string, current: string) => {
    try {
      const res = await fetch(`/api/chart/workspaces/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error('Erreur');
      const w = data.workspace;
      const create = await fetch('/api/chart/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${w.name} (${lang === 'fr' ? 'copie' : 'copy'})`,
          payload: {
            symbol: w.symbol, timeframe: w.timeframe, chartType: w.chartType,
            indicators: w.indicators, drawings: w.drawings, panelConfig: w.panelConfig,
          },
        }),
      });
      if (!create.ok) throw new Error('Erreur');
      await refreshWorkspaces();
    } catch { alert('Duplication impossible'); }
    void current;
  };

  // Export / import du workspace courant (fichier JSON)
  const exportCurrent = () => {
    const store = useChartStore.getState();
    const payload = {
      version: 1,
      product: 'DONCIEL CHART PRO',
      workspace: {
        symbol: store.symbol, timeframe: store.timeframe, chartType: store.chartType,
        indicators: store.indicators, drawings: store.drawings,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `donciel-workspace-${store.symbolName}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const w = data?.workspace;
      if (!w || typeof w !== 'object') throw new Error('Format invalide');
      const name = window.prompt(lang === 'fr' ? 'Nom du workspace importé :' : 'Imported workspace name:', `Import ${w.symbol ?? ''}`);
      if (!name) return;
      const res = await fetch('/api/chart/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, payload: w }),
      });
      if (!res.ok) throw new Error('Erreur');
      await refreshWorkspaces();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Import impossible');
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 shrink-0 text-xs">
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">{lang === 'fr' ? 'Espaces' : 'Workspaces'}</span>
          <ChevronDown className="w-3 h-3 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={saveCurrent} className="text-sm">
          <Save className="w-3.5 h-3.5" />
          {lang === 'fr' ? 'Enregistrer le workspace courant…' : 'Save current workspace…'}
          {saving && <Loader2 className="w-3 h-3 animate-spin ml-auto" />}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={exportCurrent} className="text-sm">
          <ChevronRight className="w-3.5 h-3.5" />
          {lang === 'fr' ? 'Exporter en fichier' : 'Export to file'}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => fileRef.current?.click()} className="text-sm">
          <Plus className="w-3.5 h-3.5" />
          {lang === 'fr' ? 'Importer depuis un fichier' : 'Import from file'}
        </DropdownMenuItem>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }}
        />
        {workspaces.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {lang === 'fr' ? 'Mes workspaces' : 'My workspaces'}
            </DropdownMenuLabel>
            <div className="max-h-56 overflow-y-auto">
              {workspaces.map((w) => (
                <DropdownMenuSub key={w.id}>
                  <DropdownMenuSubTrigger className="text-sm" onClick={() => void load(w.id)}>
                    <span className="truncate flex-1">{w.name}</span>
                    {w.id === activeWorkspaceId && <Check className="w-3.5 h-3.5 text-green-500" />}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem onClick={() => void load(w.id)} className="text-sm">
                      <FolderOpen className="w-3.5 h-3.5" /> {lang === 'fr' ? 'Charger' : 'Load'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void rename(w.id, w.name)} className="text-sm">
                      <Type className="w-3.5 h-3.5" /> {lang === 'fr' ? 'Renommer' : 'Rename'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void duplicate(w.id, w.name)} className="text-sm">
                      <Plus className="w-3.5 h-3.5" /> {lang === 'fr' ? 'Dupliquer' : 'Duplicate'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void remove(w.id)} className="text-sm text-red-500">
                      <Trash2 className="w-3.5 h-3.5" /> {lang === 'fr' ? 'Supprimer' : 'Delete'}
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ))}
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export async function refreshWorkspaces() {
  try {
    const res = await fetch('/api/chart/workspaces');
    const data = await res.json();
    if (res.ok) useChartStore.getState().setWorkspaces(data.workspaces ?? []);
  } catch { /* offline */ }
}
