// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — contrat standard « source de marché ».
// Couche d'abstraction broker-agnostique : toute bourse de données
// (Deriv, MT5, Binance, flux interne…) implémente cette interface
// et devient utilisable par la charte SANS modifier le moteur.
//
// Le moteur (DataFeed) ne connaît QUE cette interface :
//   · fetchCandles    → historique paginé (epochs UTC secondes)
//   · subscribeTicks  → temps réel (ticks + état du flux)
//   · probe           → sonde optionnelle de joignabilité
// Le registre (registry.ts) ordonne les sources et bascule
// automatiquement sur la suivante en cas d'échec.
// ═════════════════════════════════════════════════════════════

import type { ChartCandle } from '../types';

/** Prix unitaire horodaté (epoch secondes UTC). */
export interface SourceTick {
  price: number;
  epochSec: number;
}

/** État du flux temps réel signalé par une source. */
export type TickStreamState =
  /** Flux vivant (premier tick ou (re)connexion confirmée). */
  | 'live'
  /** Flux interrompu ; la source tente de se rétablir seule. */
  | 'down'
  /** Flux rétabli après coupure → le moteur comble le trou de données. */
  | 'resumed';

/** Désabonnement du flux temps réel. */
export type TickUnsubscriber = () => void;

/**
 * CONTRAT STANDARD : une source de marché pour la charte.
 * Implémenter cette interface = brancher un nouveau broker.
 * (voir README.md du dossier pour la marche à suivre)
 */
export interface MarketSource {
  /** Identifiant technique unique (ex. 'deriv-server'). */
  readonly id: string;
  /** Libellé affiché dans la barre de statut de la charte. */
  readonly label: string;

  /**
   * Sonde optionnelle : la source est-elle joignable DEPUIS CE CONTEXTE
   * (navigateur / serveur) ? Rejette si indisponible. Absente → la source
   * est considérée candidate dès le départ (testée au premier appel).
   */
  probe?(timeoutMs?: number): Promise<void>;

  /**
   * Historique : `count` bougies de granularité `granularitySec` (secondes),
   * page la plus récente ; avec `end` → bougies STRICTEMENT antérieures à
   * `end` (pagination rétrograde). Le mapping broker→symbole et les plafonds
   * propres au broker restent DANS la source.
   */
  fetchCandles(
    symbol: string,
    granularitySec: number,
    count: number,
    end?: number
  ): Promise<ChartCandle[]>;

  /**
   * Temps réel : souscription aux ticks du symbole. `onState` signale
   * l'état du flux ('live' / 'down' / 'resumed'). Rejette si la
   * souscription est impossible (marché fermé, refus broker) — la charte
   * reste alors utilisable en historique.
   */
  subscribeTicks(
    symbol: string,
    onTick: (tick: SourceTick) => void,
    onState: (state: TickStreamState) => void
  ): Promise<TickUnsubscriber>;

  /** Libère les ressources propres à cette instance de source. */
  close(): void;
}
