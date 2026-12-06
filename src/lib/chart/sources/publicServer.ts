// ═════════════════════════════════════════════════════════════
// Source de marché « Marchés publics — Binance/Yahoo ».
// Adaptateur du contrat MarketSource : cours réels sans clé ni
// compte, servis par la route /api/market/candles (le serveur
// interroge Binance — miroir public — puis Twelve Data/Yahoo ;
// aucun WS et aucun egress Deriv/Cloudflare). Le temps réel est
// un polling léger (8 s) de la bougie en cours, tolérant aux
// coupures ('down'/'resumed').
// ═════════════════════════════════════════════════════════════

import type { ChartCandle } from '../types';
import type { MarketSource, SourceTick, TickStreamState, TickUnsubscriber } from './types';

const MAX_CANDLES = 1000;
const POLL_MS = 8000;

export class PublicServerSource implements MarketSource {
  readonly id = 'public-data';
  readonly label = 'Marchés publics — Binance/Yahoo';

  async fetchCandles(
    symbol: string,
    granularitySec: number,
    count: number,
    end?: number
  ): Promise<ChartCandle[]> {
    const params = new URLSearchParams({
      symbol,
      granularity: String(granularitySec),
      count: String(Math.min(Math.max(1, count), MAX_CANDLES)),
    });
    if (end) params.set('end', String(end));
    const res = await fetch(`/api/market/candles?${params}`);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || `Erreur ${res.status}`);
    }
    const data = (await res.json()) as { candles?: ChartCandle[] };
    return data.candles ?? [];
  }

  /**
   * Temps réel par polling de la bougie 1m en cours (prix = dernier
   * close). Premier succès → 'live' ; échec après flux vivant → 'down' ;
   * rétablissement → 'resumed' (le moteur comble le trou).
   */
  subscribeTicks(
    symbol: string,
    onTick: (tick: SourceTick) => void,
    onState: (state: TickStreamState) => void
  ): Promise<TickUnsubscriber> {
    return new Promise<TickUnsubscriber>((resolve) => {
      let stopped = false;
      let everLive = false;
      let down = false;
      const poll = async () => {
        if (stopped) return;
        try {
          const candles = await this.fetchCandles(symbol, 60, 2);
          const last = candles[candles.length - 1];
          if (!last) return;
          if (down) {
            down = false;
            onState('resumed');
          }
          if (!everLive) {
            everLive = true;
            onState('live');
          }
          onTick({ price: last.close, epochSec: last.time });
        } catch {
          // Avant le premier succès : on reste discret (la charte affiche
          // déjà l'erreur du chargement). Après : coupure temporaire.
          if (everLive && !down) {
            down = true;
            onState('down');
          }
        }
      };
      void poll();
      const timer = setInterval(() => void poll(), POLL_MS);
      resolve(() => {
        stopped = true;
        clearInterval(timer);
      });
    });
  }

  close() {
    /* polling sans ressource persistante : rien à fermer */
  }
}
