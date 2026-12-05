// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — types partagés du moteur de charte.
// Modules indépendants : data feed, timeframes, indicateurs,
// dessins, workspaces. Aucune dépendance UI ici.
// ═════════════════════════════════════════════════════════════

/** Bougie OHLC (epoch secondes UTC). */
export interface ChartCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** Types de graphique supportés. « hollow » : prévu, non encore implémenté. */
export type ChartType =
  | 'candles'
  | 'heikin'
  | 'bars'
  | 'line'
  | 'area'
  | 'baseline'
  | 'hollow';

export const CHART_TYPES: Array<{
  id: ChartType;
  labelFr: string;
  labelEn: string;
  available: boolean;
}> = [
  { id: 'candles', labelFr: 'Chandeliers', labelEn: 'Candlesticks', available: true },
  { id: 'heikin', labelFr: 'Heikin Ashi', labelEn: 'Heikin Ashi', available: true },
  { id: 'bars', labelFr: 'Barres OHLC', labelEn: 'OHLC Bars', available: true },
  { id: 'line', labelFr: 'Ligne', labelEn: 'Line', available: true },
  { id: 'area', labelFr: 'Aire', labelEn: 'Area', available: true },
  { id: 'baseline', labelFr: 'Baseline', labelEn: 'Baseline', available: true },
  { id: 'hollow', labelFr: 'Chandeliers creux', labelEn: 'Hollow candles', available: false }, // prévu
];

/** Paramètre d'indicateur (nombre ou couleur). */
export interface IndicatorParamDef {
  key: string;
  label: string;
  type: 'number' | 'color';
  default: number | string;
  min?: number;
  max?: number;
  step?: number;
}

/** Sortie d'un calcul d'indicateur — séries traçables. */
export interface IndicatorSeries {
  name: string;
  kind: 'line' | 'histogram' | 'band';
  color: string;
  lineWidth?: number;
  /** Ligne de base pour les histogrammes (ex. 0 pour MACD). */
  base?: number;
  /** Bande : remplissage entre upper/lower (ex. Bollinger). */
  fillTop?: string;
  fillBottom?: string;
  data: Array<{ time: number; value: number }>;
}

export interface IndicatorResult {
  series: IndicatorSeries[];
  /** Événements de structure de marché (flèches BOS/CHoCH). */
  markers?: Array<{ time: number; position: 'aboveBar' | 'belowBar'; shape: 'arrowUp' | 'arrowDown'; text: string; color: string }>;
  /** Valeurs légende par bougie : [{ time, values: {nom: v} }] */
  legend?: Map<number, Record<string, number>>;
}

/** Définition d'un indicateur intégré (module autonome). */
export interface IndicatorDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  /** true = se trace sur la charte de prix ; false = panneau séparé. */
  overlay: boolean;
  /** Nécessite un volume réel (caché si le flux n'en fournit pas). */
  needsVolume?: boolean;
  params: IndicatorParamDef[];
  calc: (candles: ChartCandle[], params: Record<string, number | string>) => IndicatorResult;
}

/** Instance d'indicateur ajoutée à la charte (état utilisateur). */
export interface IndicatorInstance {
  /** Identifiant unique de l'instance. */
  uid: string;
  /** Id de définition (intégré) ou de l'indicateur personnalisé. */
  type: string;
  /** true si type désigne un indicateur personnalisé du LAB. */
  custom?: boolean;
  params: Record<string, number | string>;
  enabled: boolean;
  /** Index de panneau : 0 = charte de prix, 1..n = panneaux séparés. */
  pane: number;
}

// ─── Dessins ────────────────────────────────────────────────

export type DrawingTool =
  | 'cursor'
  | 'crosshair'
  | 'hline'
  | 'vline'
  | 'trend'
  | 'ray'
  | 'extended'
  | 'rect'
  | 'price-range'
  | 'date-range'
  | 'text'
  | 'fib'
  | 'fib-ext'
  | 'channel'
  | 'trend-channel'
  | 'zone'
  | 'position-long'
  | 'position-short';

export interface DrawingPoint {
  /** Epoch secondes (peut être entre deux bougies → interpolé au rendu). */
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  width: number;
  dashed?: boolean;
  /** Remplissage (rect, zones, positions). */
  fill?: string;
  /** Texte (outil texte / annotation). */
  text?: string;
  fontSize?: number;
}

export interface Drawing {
  id: string;
  tool: DrawingTool;
  symbol: string;
  points: DrawingPoint[];
  style: DrawingStyle;
  locked?: boolean;
  hidden?: boolean;
  createdAt: number;
}

// ─── Workspaces ─────────────────────────────────────────────

export interface WorkspacePayload {
  symbol: string;
  timeframe: number;
  chartType: ChartType;
  indicators: IndicatorInstance[];
  /** Dessins groupés par symbole. */
  drawings: Record<string, Drawing[]>;
  panelConfig: {
    watchlistOpen?: boolean;
    bottomPanel?: 'indicators' | 'drawings' | 'alerts' | 'info' | 'none';
    bottomHeight?: number;
    favorites?: string[];
  };
}

export interface ChartWorkspaceMeta {
  id: string;
  name: string;
  symbol: string;
  timeframe: number;
  chartType: string;
  isDefault: boolean;
  updatedAt: string;
}

// ─── Alertes ────────────────────────────────────────────────

export type AlertConditionType =
  | 'price_above'
  | 'price_below'
  | 'price_cross_up'
  | 'price_cross_down'
  | 'rsi_above'
  | 'rsi_below'
  | 'ema_cross_up'
  | 'ema_cross_down'
  | 'macd_cross_up'
  | 'macd_cross_down';

export interface AlertCondition {
  type: AlertConditionType;
  /** Niveau de prix ou seuil d'indicateur. */
  value: number;
  /** Paramètres d'indicateur (ex. période EMA). */
  period?: number;
}

export interface ChartAlertTrigger {
  at: number;
  price: number;
  value: number;
}

// ─── Historique / pagination ────────────────────────────────

export interface HistoryPage {
  candles: ChartCandle[];
  /** true si le serveur n'a rien renvoyé de plus (début de données atteint). */
  exhausted: boolean;
}

export type FeedStatus = 'idle' | 'loading' | 'loading-history' | 'ready' | 'live' | 'error';

export interface FeedState {
  status: FeedStatus;
  /** true = toutes les pages disponibles ont été chargées. */
  historyExhausted: boolean;
  /** Nombre de bougies chargées pour (symbole, TF) courant. */
  loadedCount: number;
  error?: string;
}
