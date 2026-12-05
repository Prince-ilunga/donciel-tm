// ═════════════════════════════════════════════════════════════
// Types partagés de la couche broker.
// Phase 1 : Deriv lecture seule (quotes, candles, positions, balance).
// Phase 3 : trading DTrader (options / multiplicateurs / synthétiques)
//           derrière le scope "trade" du token — jamais de MT5.
// ═════════════════════════════════════════════════════════════

export type BrokerPlatform = 'DERIV' | 'DERIV_MT5' | 'WELTRADE_MT5';

/** Bougie OHLC (epoch en secondes). */
export interface BrokerCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Volume fourni par Deriv quand disponible (0 ou absent sinon). */
  volume?: number;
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

/** Mise à jour de solde (flux temps réel). */
export interface BrokerBalanceUpdate {
  balance: number;
  currency: string;
  loginId?: string;
}

export type BalanceCallback = (update: BrokerBalanceUpdate) => void;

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

/** Résultat d'un test de connexion (lecture uniquement). */
export interface BrokerConnectionTest {
  ok: boolean;
  loginId?: string;
  currency?: string;
  balance?: number;
  isVirtual?: boolean;
  scopes?: string[];
  error?: string;
}

// ═════════════════════════════════════════════════════════════
// Phase 3 — Trading DTrader (options / multiplicateurs)
// ═════════════════════════════════════════════════════════════

/** Types de contrats exposés par le ticket de trading. */
export type BrokerContractType = 'MULTUP' | 'MULTDOWN' | 'CALL' | 'PUT';

/** Paramètres d'un ordre DTrader (proposal → buy). */
export interface BrokerTradeTicket {
  contractType: BrokerContractType;
  symbol: string;
  stake: number;
  currency: string;
  /** Multiplicateur (MULTUP/MULTDOWN uniquement) : 10..1000. */
  multiplier?: number;
  /** Durée (CALL/PUT) : nombre de ticks ou de minutes. */
  duration?: number;
  durationUnit?: 't' | 'm';
  /** SL/TP absolus (multiplicateurs, fournis ensemble). */
  stopLoss?: number;
  takeProfit?: number;
  /** Deal cancellation (protection, frais ~0.5%) — multiplicateurs. */
  dealCancellation?: boolean;
}

/** Aperçu d'un contrat avant exécution (proposal). */
export interface BrokerProposal {
  proposalId: string;
  askPrice: number;
  payout: number;
  spotPrice: number;
  currency: string;
  longcode: string;
  commission?: number;
}

/** Résultat d'une exécution (buy). */
export interface BrokerBuyResult {
  contractId: string;
  transactionId?: string;
  buyPrice: number;
  payout: number;
  purchaseTime?: number;
  longcode?: string;
  balanceAfter?: number;
  startTime?: number;
  symbol: string;
  contractType: string;
}

/** Résultat d'une clôture (sell at market). */
export interface BrokerSellResult {
  contractId: string;
  sellPrice: number;
  profit?: number;
  balanceAfter?: number;
}
