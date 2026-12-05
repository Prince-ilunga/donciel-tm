// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — store d'état de la charte (zustand).
// Ne contient AUCUNE donnée de prix : le flux est géré par DataFeed.
// Les dessins sont historisés pour undo/redo.
// ═════════════════════════════════════════════════════════════

import { create } from 'zustand';
import type { ChartType, ChartWorkspaceMeta, Drawing, DrawingTool, IndicatorInstance } from '@/lib/chart/types';

export interface CustomIndicatorItem {
  id: string;
  name: string;
  code: string;
  version: number;
  updatedAt: string;
}

interface ChartState {
  // Instrument & vue
  symbol: string;
  symbolName: string;
  timeframe: number; // secondes
  chartType: ChartType;
  hasVolume: boolean;

  // Indicateurs
  indicators: IndicatorInstance[];
  customIndicators: CustomIndicatorItem[];

  // Dessins (par symbole) + historique undo/redo
  drawings: Record<string, Drawing[]>;
  activeTool: DrawingTool;
  selectedDrawingId: string | null;
  undoStack: Array<Record<string, Drawing[]>>;
  redoStack: Array<Record<string, Drawing[]>>;

  // Panneaux / layout
  showWatchlist: boolean;
  bottomPanel: 'indicators' | 'drawings' | 'alerts' | 'info' | 'none';
  fullscreen: boolean;

  // Workspaces
  workspaces: ChartWorkspaceMeta[];
  activeWorkspaceId: string | null;

  // Actions
  setSymbol: (symbol: string, name?: string) => void;
  setTimeframe: (seconds: number) => void;
  setChartType: (t: ChartType) => void;
  setHasVolume: (v: boolean) => void;

  addIndicator: (inst: IndicatorInstance) => void;
  removeIndicator: (uid: string) => void;
  updateIndicator: (uid: string, patch: Partial<IndicatorInstance>) => void;
  setCustomIndicators: (list: CustomIndicatorItem[]) => void;

  setTool: (t: DrawingTool) => void;
  selectDrawing: (id: string | null) => void;
  commitDrawing: (d: Drawing) => void;
  updateDrawing: (d: Drawing) => void;
  removeDrawing: (symbol: string, id: string) => void;
  patchDrawing: (symbol: string, id: string, patch: Partial<Drawing>) => void;
  clearDrawingsForSymbol: (symbol: string) => void;
  undo: () => void;
  redo: () => void;
  loadDrawings: (map: Record<string, Drawing[]>) => void;

  setShowWatchlist: (v: boolean) => void;
  setBottomPanel: (p: ChartState['bottomPanel']) => void;
  setFullscreen: (v: boolean) => void;

  setWorkspaces: (list: ChartWorkspaceMeta[]) => void;
  setActiveWorkspace: (id: string | null) => void;
}

export const useChartStore = create<ChartState>((set, get) => ({
  symbol: 'frxXAUUSD',
  symbolName: 'XAUUSD',
  timeframe: 3600,
  chartType: 'candles',
  hasVolume: false,

  indicators: [],
  customIndicators: [],

  drawings: {},
  activeTool: 'cursor',
  selectedDrawingId: null,
  undoStack: [],
  redoStack: [],

  showWatchlist: true,
  bottomPanel: 'indicators',
  fullscreen: false,

  workspaces: [],
  activeWorkspaceId: null,

  setSymbol: (symbol, name) => set({ symbol, symbolName: name ?? symbol, selectedDrawingId: null }),
  setTimeframe: (timeframe) => set({ timeframe }),
  setChartType: (chartType) => set({ chartType }),
  setHasVolume: (hasVolume) => set({ hasVolume }),

  addIndicator: (inst) => set((s) => ({ indicators: [...s.indicators, inst] })),
  removeIndicator: (uid) => set((s) => ({ indicators: s.indicators.filter((i) => i.uid !== uid) })),
  updateIndicator: (uid, patch) => set((s) => ({
    indicators: s.indicators.map((i) => (i.uid === uid ? { ...i, ...patch } : i)),
  })),
  setCustomIndicators: (customIndicators) => set({ customIndicators }),

  setTool: (activeTool) => set({ activeTool, selectedDrawingId: activeTool === 'cursor' ? get().selectedDrawingId : null }),
  selectDrawing: (selectedDrawingId) => set({ selectedDrawingId }),

  commitDrawing: (d) => set((s) => {
    const map = { ...s.drawings };
    map[d.symbol] = [...(map[d.symbol] ?? []), d];
    return { drawings: map, undoStack: [...s.undoStack.slice(-50), s.drawings], redoStack: [], activeTool: s.activeTool };
  }),
  updateDrawing: (d) => set((s) => {
    const map = { ...s.drawings };
    const list = map[d.symbol] ?? [];
    const idx = list.findIndex((x) => x.id === d.id);
    if (idx === -1) return {};
    map[d.symbol] = list.map((x) => (x.id === d.id ? d : x));
    return { drawings: map, undoStack: [...s.undoStack.slice(-50), s.drawings], redoStack: [] };
  }),
  removeDrawing: (symbol, id) => set((s) => {
    const map = { ...s.drawings };
    map[symbol] = (map[symbol] ?? []).filter((d) => d.id !== id);
    return { drawings: map, selectedDrawingId: null, undoStack: [...s.undoStack.slice(-50), s.drawings], redoStack: [] };
  }),
  patchDrawing: (symbol, id, patch) => set((s) => {
    const map = { ...s.drawings };
    map[symbol] = (map[symbol] ?? []).map((d) => (d.id === id ? { ...d, ...patch } : d));
    return { drawings: map };
  }),
  clearDrawingsForSymbol: (symbol) => set((s) => {
    const map = { ...s.drawings };
    if (map[symbol]?.length) {
      return { drawings: { ...map, [symbol]: [] }, undoStack: [...s.undoStack.slice(-50), s.drawings], redoStack: [], selectedDrawingId: null };
    }
    return {};
  }),
  undo: () => set((s) => {
    const prev = s.undoStack[s.undoStack.length - 1];
    if (!prev) return {};
    return { drawings: prev, undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, s.drawings], selectedDrawingId: null };
  }),
  redo: () => set((s) => {
    const next = s.redoStack[s.redoStack.length - 1];
    if (!next) return {};
    return { drawings: next, redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, s.drawings], selectedDrawingId: null };
  }),
  loadDrawings: (map) => set({ drawings: map, undoStack: [], redoStack: [], selectedDrawingId: null }),

  setShowWatchlist: (showWatchlist) => set({ showWatchlist }),
  setBottomPanel: (bottomPanel) => set({ bottomPanel }),
  setFullscreen: (fullscreen) => set({ fullscreen }),

  setWorkspaces: (workspaces) => set({ workspaces }),
  setActiveWorkspace: (activeWorkspaceId) => set({ activeWorkspaceId }),
}));

// Hook d'inspection/devtools client : expose l'état de la charte pour les
// tests automatisés et le débogage. État UI uniquement — aucune donnée
// sensible (le flux de prix ne transite pas par ce store).
if (typeof window !== 'undefined') {
  (window as unknown as { __doncielChart?: unknown }).__doncielChart = useChartStore;
}
