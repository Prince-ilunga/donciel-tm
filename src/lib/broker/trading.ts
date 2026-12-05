// ═════════════════════════════════════════════════════════════
// Validation des tickets de trading DTrader (Phase 3).
// Toutes les routes d'exécution passent par ici avant tout appel
// à l'API Deriv — garde-fou serveur contre les paramètres invalides.
// ═════════════════════════════════════════════════════════════

import type { BrokerTradeTicket, BrokerContractType } from './types';
import { marketKindOf } from './symbols';

const CONTRACT_TYPES: BrokerContractType[] = ['MULTUP', 'MULTDOWN', 'CALL', 'PUT'];

/** Plages de sécurité (USD ou devise du compte). */
export const STAKE_MIN = 0.35;
export const STAKE_MAX = 2000;
export const SLTP_MIN = 0.01;
export const SLTP_MAX = 50000;
export const TICKS_MIN = 1;
export const TICKS_MAX = 10;
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 60;
export const MULTIPLIER_MIN = 10;
export const MULTIPLIER_MAX = 1000;

export interface TicketParseResult {
  ok: boolean;
  ticket?: BrokerTradeTicket;
  error?: string;
}

/**
 * Valide et normalise un ticket de trading reçu du navigateur.
 * - Le symbole doit être un actif Deriv connu (frx*, cry*, synthétiques…).
 * - Multiplicateurs : MULTIUP/MULTDOWN, SL/TP fournis ensemble.
 * - Options : CALL/PUT, durée en ticks (synthétiques) ou minutes (forex/crypto).
 */
export function parseTicket(body: unknown, accountCurrency: string | null): TicketParseResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide' };
  }
  const b = body as Record<string, unknown>;

  const contractType = String(b.contractType || '').toUpperCase() as BrokerContractType;
  if (!CONTRACT_TYPES.includes(contractType)) {
    return { ok: false, error: 'Type de contrat invalide (MULTUP, MULTDOWN, CALL, PUT)' };
  }

  const symbol = String(b.symbol || '').trim();
  // Symboles Deriv : préfixes minuscules autorisés (frxXAUUSD, cryBTCUSD,
  // 1HZ100V, R_100…) — le reste en majuscules.
  if (!symbol || !/^[A-Za-z0-9_]{2,40}$/.test(symbol)) {
    return { ok: false, error: 'Symbole invalide' };
  }

  const stake = Number(b.stake);
  if (!Number.isFinite(stake) || stake < STAKE_MIN || stake > STAKE_MAX) {
    return {
      ok: false,
      error: `Mise invalide : entre ${STAKE_MIN} et ${STAKE_MAX}`,
    };
  }

  const ticket: BrokerTradeTicket = {
    contractType,
    symbol,
    stake: Math.round(stake * 100) / 100,
    currency: accountCurrency || 'USD',
  };

  if (contractType === 'MULTUP' || contractType === 'MULTDOWN') {
    const multiplier = Number(b.multiplier);
    if (!Number.isInteger(multiplier) || multiplier < MULTIPLIER_MIN || multiplier > MULTIPLIER_MAX) {
      return { ok: false, error: `Multiplicateur invalide : entre x${MULTIPLIER_MIN} et x${MULTIPLIER_MAX}` };
    }
    ticket.multiplier = multiplier;

    // SL/TP : soit les deux, soit aucun.
    const hasSl = b.stopLoss !== undefined && b.stopLoss !== null && b.stopLoss !== '';
    const hasTp = b.takeProfit !== undefined && b.takeProfit !== null && b.takeProfit !== '';
    if (hasSl !== hasTp) {
      return { ok: false, error: 'Stop Loss et Take Profit doivent être fournis ensemble' };
    }
    if (hasSl && hasTp) {
      const sl = Number(b.stopLoss);
      const tp = Number(b.takeProfit);
      if (!Number.isFinite(sl) || sl < SLTP_MIN || sl > SLTP_MAX) {
        return { ok: false, error: `Stop Loss invalide : entre ${SLTP_MIN} et ${SLTP_MAX}` };
      }
      if (!Number.isFinite(tp) || tp < SLTP_MIN || tp > SLTP_MAX) {
        return { ok: false, error: `Take Profit invalide : entre ${SLTP_MIN} et ${SLTP_MAX}` };
      }
      ticket.stopLoss = Math.round(sl * 100) / 100;
      ticket.takeProfit = Math.round(tp * 100) / 100;
    }
    ticket.dealCancellation = b.dealCancellation === true;
  } else {
    // CALL / PUT
    const duration = Number(b.duration);
    const unit = String(b.durationUnit || 't') === 'm' ? 'm' : 't';
    if (!Number.isInteger(duration)) {
      return { ok: false, error: 'Durée invalide' };
    }
    if (unit === 't' && (duration < TICKS_MIN || duration > TICKS_MAX)) {
      return { ok: false, error: `Durée invalide : ${TICKS_MIN} à ${TICKS_MAX} ticks` };
    }
    if (unit === 'm' && (duration < MINUTES_MIN || duration > MINUTES_MAX)) {
      return { ok: false, error: `Durée invalide : ${MINUTES_MIN} à ${MINUTES_MAX} minutes` };
    }
    ticket.duration = duration;
    ticket.durationUnit = unit;
  }

  return { ok: true, ticket };
}

/**
 * Unité de durée par défaut selon l'actif : ticks pour les synthétiques,
 * minutes pour le forex et la crypto (rise/fall Deriv).
 */
export function defaultDurationUnitFor(symbol: string): 't' | 'm' {
  return marketKindOf(symbol) === 'synthetic' ? 't' : 'm';
}

/** Traduit les codes d'erreur Deriv en messages français compréhensibles. */
export function friendlyDerivError(code: string, raw: string): string {
  switch (code) {
    case 'PermissionDenied':
      return 'Ce token n\'a pas la permission « Commerce ». Crée un token API Deriv avec l\'autorisation « Commerce » activée, puis mets-le à jour dans Comptes & Marchés.';
    case 'InsufficientBalance':
      return 'Solde insuffisant sur ce compte pour couvrir cette mise.';
    case 'MarketIsClosed':
      return 'Ce marché est actuellement fermé (hors heures d\'ouverture).';
    case 'ContractBuyOutOfRange':
    case 'ContractBuyValidationError':
      return 'Ce contrat n\'est pas disponible avec ces paramètres (mise, durée ou multiplicateur).';
    case 'OfferExpired':
      return 'Le prix a expiré — relance l\'aperçu puis confirme à nouveau.';
    case 'InvalidContractType':
      return 'Ce type de contrat n\'est pas disponible sur cet actif (ex : multiplicateurs indisponibles ici).';
    case 'RateLimit':
      return 'Trop de requêtes vers Deriv — attends quelques secondes et réessaie.';
    case 'AuthorizationRequired':
      return 'Le token Deriv a été révoqué ou a expiré (90 jours max). Mets-le à jour.';
    default:
      return raw || 'Erreur Deriv — réessaie dans quelques secondes.';
  }
}
