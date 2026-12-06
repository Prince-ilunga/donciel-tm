// ═════════════════════════════════════════════════════════════
// Source de marché « Deriv — direct navigateur ».
// Adaptateur Deriv du contrat MarketSource, via le WebSocket
// public Deriv ouvert depuis l'onglet (aucun secret : app_id
// public uniquement). Contourne les blocages réseau du relais
// serveur (520 Deriv depuis certains hébergeurs).
// La connexion WS est un singleton partagé (dérivWs.ts) : close()
// ne la ferme pas, seules les souscriptions sont disposées.
// ═════════════════════════════════════════════════════════════

import { fetchCandlesViaWs, getDerivWs } from '../derivWs';
import type { ChartCandle } from '../types';
import type { MarketSource, SourceTick, TickStreamState, TickUnsubscriber } from './types';
import { clampDerivGranularity } from './derivServer';

export class DerivBrowserSource implements MarketSource {
  readonly id = 'deriv-browser';
  readonly label = 'Deriv — direct navigateur';

  /** Sonde : le WS navigateur s'ouvre-t-il dans le délai imparti ? */
  async probe(timeoutMs = 10000): Promise<void> {
    await getDerivWs().connect(timeoutMs);
  }

  async fetchCandles(
    symbol: string,
    granularitySec: number,
    count: number,
    end?: number
  ): Promise<ChartCandle[]> {
    return fetchCandlesViaWs(symbol, clampDerivGranularity(granularitySec), count, end);
  }

  async subscribeTicks(
    symbol: string,
    onTick: (tick: SourceTick) => void,
    onState: (state: TickStreamState) => void
  ): Promise<TickUnsubscriber> {
    const ws = getDerivWs();
    // Reprise après coupure : 'resumed' → le moteur comble le trou ;
    // le statut live repart au premier tick suivant.
    let liveStarted = false;
    const unsubReconnect = ws.onReconnect(() => {
      liveStarted = false;
      onState('resumed');
    });
    try {
      const unsub = await ws.subscribeTicks(symbol, (t) => {
        if (!liveStarted) {
          liveStarted = true;
          onState('live');
        }
        onTick({ price: t.quote, epochSec: t.epoch });
      });
      return () => {
        unsub();
        unsubReconnect();
      };
    } catch (e) {
      unsubReconnect();
      throw e;
    }
  }

  close() {
    /* WS partagé (onglet entier) : géré par dérivWs.ts, rien à fermer */
  }
}
