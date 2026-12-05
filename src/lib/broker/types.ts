// ═════════════════════════════════════════════════════════════
// Types partagés de la couche broker — Phase 1 : Deriv lecture seule
// Aucune fonction d'exécution d'ordre n'existe volontairement.
// ═════════════════════════════════════════════════════════════

export type BrokerPlatform = 'DERIV' | 'DERIV_MT5' | 'WELTRADE_MT5';

/** Bougie OHLC (epoch en secondes). */
export interface BrokerCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Cotation temps réel. */
export interface BrokerQuote {
  symbol: string;
  displayName: string;
  quote: number;
  epoch: number;
  pipSize?: number;
}

export type QuoteCallback = (quote: BrokerQuote) => void;

/** Instrument (actif) proposé par le broker. */
export interface BrokerInstrument {
  symbol: string;
  displayName: string;
  market: string;       // forex, cryptocurrency, synthetic_index…
  marketName: string;   // nom lisible du marché
  isOpen: boolean;
  source: 'DERIV' | 'TRADINGVIEW' | 'MANUAL';
}

/** Position ouverte (lecture seule). */
export interface BrokerPosition {
  positionId: string;
  symbol: string;
  displayName: string;
  direction: 'LONG' | 'SHORT';
  type: string;          // contract_type brut (CALL, PUT, MULTUP, MULTDOWN…)
  stake: number;         // montant engagé (buy_price)
  payout?: number;
  entrySpot?: number;
  currentSpot?: number;
  profit?: number;
  currency?: string;
  openTime: number;      // epoch secondes
  expiryTime?: number;
  longcode?: string;
}

/** Trade clôturé récupéré chez le broker (pour l'import dans le journal). */
export interface BrokerClosedTrade {
  positionId: string;
  symbol: string;
  displayName: string;
  direction: 'LONG' | 'SHORT';
  type: string;
  entryPrice: number;
  exitPrice: number | null;
  pnl: number | null;
  stake: number;
  currency?: string;
  purchaseTime: number;  // epoch secondes
  sellTime: number | null;
  longcode?: string;
}

/** Résultat d'un test de connexion (aucun ordre, lecture uniquement). */
export interface BrokerConnectionTest {
  ok: boolean;
  loginId?: string;
  currency?: string;
  balance?: number;
  isVirtual?: boolean;
  error?: string;
}
