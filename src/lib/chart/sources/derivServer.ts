// ═════════════════════════════════════════════════════════════
// Source de marché « Deriv — relais serveur ».
// Adaptateur Deriv du contrat MarketSource, via les routes API
// existantes (/api/broker/candles, /api/broker/quotes en SSE).
// Toute la spécificité Deriv vit ICI (granularités autorisées,
// plafond 1 000 bougies, mapping SSE) — le moteur de charte ne
// connaît que le contrat standard.
// ═════════════════════════════════════════════════════════════

import { DERIV_GRANULARITIES } from '@/lib/broker/symbols';
import type { ChartCandle } from '../types';
import type { MarketSource, SourceTick, TickStreamState, TickUnsubscriber } from './types';

/** Plafond Deriv : bougies par requête ticks_history. */
const MAX_CANDLES = 1000;

/** Ramène une granularité générique (secondes) à une valeur acceptée par Deriv. */
export function clampDerivGranularity(sec: number): number {
  return DERIV_GRANULARITIES.includes(sec) ? sec : 3600;
}

export class DerivServerSource implements MarketSource {
  readonly id = 'deriv-server';
  readonly label = 'Deriv — relais serveur';

  async fetchCandles(
    symbol: string,
    granularitySec: number,
    count: number,
    end?: number
  ): Promise<ChartCandle[]> {
    const params = new URLSearchParams({
      symbol,
      granularity: String(clampDerivGranularity(granularitySec)),
      count: String(Math.min(Math.max(1, count), MAX_CANDLES)),
    });
    if (end) params.set('end', String(end));
    const res = await fetch(`/api/broker/candles?${params}`);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || `Erreur ${res.status}`);
    }
    const data = (await res.json()) as { candles?: ChartCandle[] };
    return data.candles ?? [];
  }

  subscribeTicks(
    symbol: string,
    onTick: (tick: SourceTick) => void,
    onState: (state: TickStreamState) => void
  ): Promise<TickUnsubscriber> {
    return new Promise<TickUnsubscriber>((resolve, reject) => {
      let es: EventSource;
      try {
        es = new EventSource(`/api/broker/quotes?symbols=${encodeURIComponent(symbol)}`);
      } catch (e) {
        reject(e instanceof Error ? e : new Error('SSE indisponible'));
        return;
      }
      // Après une coupure, la réouverture signale 'resumed' : le moteur
      // comble alors le trou de données (recharge de la page récente).
      let sawDown = false;
      es.addEventListener('open', () => onState(sawDown ? 'resumed' : 'live'));
      es.addEventListener('hb', () => onState('live'));
      es.addEventListener('quote', (ev) => {
        try {
          const q = JSON.parse((ev as MessageEvent).data) as { symbol: string; quote: number; epoch: number };
          if (q.symbol !== symbol || !Number.isFinite(q.quote)) return;
          onTick({ price: q.quote, epochSec: q.epoch });
        } catch { /* tick ignoré */ }
      });
      es.addEventListener('error', () => {
        sawDown = true;
        onState('down'); // l'EventSource du navigateur reconnecte seul
      });
      resolve(() => es.close());
    });
  }

  close() {
    /* sans état propre : chaque souscription ferme son EventSource */
  }
}
