// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — DataFeed connecté en direct au WebSocket
// Deriv depuis le navigateur (option A).
// - Hérite de DataFeed : cache global, fusion sans doublons,
//   agrégation 1w/1mo, construction de bougies temps réel,
//   pagination cursor-based — tout le moteur est réutilisé à
//   l'identique du flux serveur.
// - Seules deux briques sont substituées :
//     · fetchPage    → ticks_history via le WS navigateur (au lieu
//                      de /api/broker/candles)
//     · connectLive  → souscription ticks via le WS navigateur
//                      (au lieu du SSE /api/broker/quotes)
// - Reprise après coupure : recharge d'une page récente pour
//   combler le trou, sans dupliquer les bougies connues.
// - Aucun secret : la connexion n'utilise que l'app_id public.
// ═════════════════════════════════════════════════════════════

import { DataFeed } from './feed';
import { fetchCandlesViaWs, getDerivWs } from './derivWs';
import type { TickUnsubscriber } from './derivWs';
import type { HistoryPage } from './types';
import type { FeedEvents } from './feed';

export class BrowserDerivFeed extends DataFeed {
  private tickBound = false;
  private liveStarted = false;
  private unsubReconnect: (() => void) | null = null;
  private unsubTicksPromise: Promise<TickUnsubscriber> | null = null;

  constructor(symbol: string, tfSeconds: number, events: FeedEvents = {}) {
    super(symbol, tfSeconds, events);
  }

  /** Page d'historique via le WS navigateur (même contrat que la route serveur). */
  protected override async fetchPage(end?: number, count = 1000): Promise<HistoryPage> {
    const raw = await fetchCandlesViaWs(this.symbol, this.tf.derivGranularity, count, end);
    return { candles: this.postProcess(raw), exhausted: raw.length < Math.min(count, 1000) };
  }

  /** Temps réel : souscription ticks sur la connexion navigateur partagée. */
  protected override connectLive(): void {
    if (this.closed || this.tickBound) return;
    const ws = getDerivWs();
    this.tickBound = true;
    this.liveStarted = false;
    // À chaque reprise du socket : recharge d'une page récente pour
    // combler le trou de données pendant la coupure.
    this.unsubReconnect = ws.onReconnect(() => { void this.refetchTopUp(); });
    const sub = ws.subscribeTicks(this.symbol, (t) => {
      if (this.closed) return;
      if (!this.liveStarted) {
        this.liveStarted = true;
        this.setStatus('live');
      }
      this.applyTick(t.quote, t.epoch);
    });
    this.unsubTicksPromise = sub;
    sub.catch(() => {
      // Souscription impossible (marché fermé, réseau) : la charte reste
      // utilisable en historique, comme avec le SSE indisponible.
      this.tickBound = false;
      this.unsubTicksPromise = null;
      this.setStatus('ready');
    });
  }

  /**
   * Recharge la page la plus récente après une reconnexion et la fusionne
   * dans le cache (sans doublons). Notifie comme un chargement initial :
   * la vue rejoint le bord vivant de la série.
   */
  private refetchTopUp(): void {
    if (this.closed || this.inflight > 0) return;
    void (async () => {
      try {
        this.setStatus('loading');
        const page = await this.fetchPage(undefined, 300);
        const all = this.store(page.candles);
        this.setStatus('ready');
        this.events.onHistory?.(all, 'initial');
        // Réactive le statut live au premier tick suivant ; la resouscription
        // du flux ticks est déjà assurée par le client WS (onopen).
        this.liveStarted = false;
      } catch {
        this.setStatus('ready');
      }
    })();
  }

  override close(): void {
    this.unsubReconnect?.();
    this.unsubReconnect = null;
    if (this.unsubTicksPromise) {
      const p = this.unsubTicksPromise;
      this.unsubTicksPromise = null;
      // Le disposer n'existe que si la souscription a abouti ; sinon noop.
      void p.then((u) => u()).catch(() => { /* souscription jamais établie */ });
    }
    this.tickBound = false;
    super.close();
  }
}
