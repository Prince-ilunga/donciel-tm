// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — client WebSocket Deriv côté navigateur.
// - Connexion WSS publique (app_id uniquement — aucun secret ici).
// - Singleton par onglet : charte, watchlist et LAB partagent la
//   même connexion et ses souscriptions multiplexées.
// - Corrélation req_id, file d'envoi sérialisée (plafond ~120
//   requêtes/minute côté Deriv, marge de sécurité).
// - Souscriptions ticks par symbole avec désabonnement individuel
//   (plusieurs consommateurs peuvent suivre le même symbole).
// - Reconnexion à backoff exponentiel (1 s → 30 s), resouscription
//   et notification des consommateurs pour combler le trou de données.
// - Reprise au retour de veille (visibilitychange — les navigateurs
//   mobiles suspendent le WS en arrière-plan).
// ═════════════════════════════════════════════════════════════

export interface DerivTick {
  symbol: string;
  quote: number;
  epoch: number;
}
export type TickHandler = (tick: DerivTick) => void;
/** Désabonne un handler précis (les autres consommateurs du symbole sont préservés). */
export type TickUnsubscriber = () => void;

interface PendingRequest {
  resolve: (v: Record<string, unknown>) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface DerivWsOptions {
  /** Intervalle minimal entre deux envois (tests : 0). Défaut 350 ms. */
  throttleMs?: number;
  /** Backoff initial de reconnexion. Défaut 1000 ms. */
  backoffMs?: number;
  /** URL de socket (tests : serveur mock). Défaut Deriv public. */
  url?: string;
}

export function derivWsUrl(): string {
  const appId = process.env.NEXT_PUBLIC_DERIV_APP_ID || '1089';
  return process.env.NEXT_PUBLIC_DERIV_WS_URL || `wss://ws.derivws.com/websockets/v3?app_id=${appId}&l=FR&brand=deriv`;
}

export class DerivWsClient {
  private ws: WebSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private userClosed = false;
  private everOpened = false;
  private reqIdSeq = 0;
  private pending = new Map<number, PendingRequest>();
  private sendQueue: Array<{ payload: Record<string, unknown>; reqId: number }> = [];
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSendAt = 0;
  private tickSubs = new Map<string, Set<TickHandler>>();
  private subIds = new Map<string, string>(); // symbol → subscription id Deriv
  private reconnectCbs = new Set<() => void>();
  private backoff: number;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly throttleMs: number;
  private readonly url: string;
  /** Injection de socket pour les tests (mock WebSocket). */
  private socketFactory: (() => WebSocket) | null = null;

  constructor(opts: DerivWsOptions = {}) {
    this.throttleMs = opts.throttleMs ?? 350;
    this.backoff = opts.backoffMs ?? 1000;
    this.url = opts.url ?? derivWsUrl();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !this.userClosed
          && this.tickSubs.size > 0 && this.ws?.readyState !== WebSocket.OPEN) {
          this.backoff = this.throttleMs === 0 ? this.backoff : 1000;
          void this.connect(10000).catch(() => { /* nouvelle tentative par le backoff */ });
        }
      });
    }
  }

  /** Injection de socket pour les tests — à appeler avant connect(). */
  setSocketFactory(fn: () => WebSocket) {
    this.socketFactory = fn;
  }

  /** Connexion (idempotente). Résout à l'ouverture, rejette à l'échec ou au délai. */
  connect(timeoutMs = 10000): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;
    this.userClosed = false;
    this.connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      let sock: WebSocket;
      try {
        sock = this.socketFactory ? this.socketFactory() : new WebSocket(this.url);
      } catch (e) {
        this.connectPromise = null;
        reject(e instanceof Error ? e : new Error('WebSocket indisponible'));
        return;
      }
      this.ws = sock;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.connectPromise = null;
        try { sock.close(); } catch { /* déjà fermé */ }
        reject(new Error('Deriv WS : délai de connexion dépassé'));
      }, timeoutMs);
      sock.onopen = () => {
        clearTimeout(timer);
        if (!settled) { settled = true; this.connectPromise = null; resolve(); }
        const wasReconnect = this.everOpened;
        this.everOpened = true;
        this.backoff = this.throttleMs === 0 ? this.backoff : 1000;
        // Resouscription de tous les flux après une reprise.
        for (const sym of this.tickSubs.keys()) this.sendSubscribe(sym);
        if (wasReconnect) for (const cb of this.reconnectCbs) { try { cb(); } catch { /* consommateur */ } }
        this.flushQueue();
      };
      sock.onmessage = (ev: MessageEvent) => this.handleMessage(ev);
      sock.onclose = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          reject(new Error('Deriv WS : connexion refusée'));
        }
        this.ws = null;
        this.sendQueue = [];
        if (this.sendTimer) { clearTimeout(this.sendTimer); this.sendTimer = null; }
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error('Deriv WS : connexion interrompue'));
        }
        this.pending.clear();
        if (!this.userClosed) this.scheduleReconnect();
      };
      sock.onerror = () => { /* l'événement close suit toujours */ };
    });
    return this.connectPromise;
  }

  /** Socket ouvert ? (états REQUEST/OPEN traités comme disponibles) */
  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private scheduleReconnect() {
    if (this.userClosed || this.reconnectTimer) return;
    if (this.tickSubs.size === 0 && this.reconnectCbs.size === 0) return; // rien à maintenir
    const delay = this.backoff;
    this.backoff = Math.min(this.backoff * 2, 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.userClosed) return;
      void this.connect(10000).catch(() => this.scheduleReconnect());
    }, delay);
  }

  private handleMessage(ev: MessageEvent) {
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(String(ev.data)) as Record<string, unknown>; } catch { return; }
    const reqId = typeof msg.req_id === 'number' ? (msg.req_id as number) : undefined;

    if (msg.error && reqId !== undefined) {
      const p = this.pending.get(reqId);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(reqId);
        const err = msg.error as { code?: string; message?: string };
        p.reject(new Error(err.message || err.code || 'Erreur Deriv'));
      }
      return;
    }

    // Résolution des requêtes ponctuelles (candles, history, active_symbols…).
    if (reqId !== undefined && this.pending.has(reqId)) {
      const p = this.pending.get(reqId)!;
      clearTimeout(p.timer);
      this.pending.delete(reqId);
      p.resolve(msg);
      // pas de return : la première réponse d'un abonnement porte aussi le tick
    }

    // Mémorise l'id de souscription (pour forget individuel).
    if (msg.subscription && typeof msg.subscription === 'object') {
      const sub = msg.subscription as { id?: string };
      const tick = msg.tick as { symbol?: string } | undefined;
      if (sub.id && tick?.symbol) this.subIds.set(String(tick.symbol), sub.id);
    }

    // Routage du flux ticks vers les consommateurs.
    if (msg.msg_type === 'tick' && msg.tick) {
      const t = msg.tick as { symbol?: string; quote?: number | string; epoch?: number };
      const sym = String(t.symbol ?? '');
      const quote = Number(t.quote);
      const epoch = Number(t.epoch);
      if (!sym || !Number.isFinite(quote) || !Number.isFinite(epoch)) return;
      const handlers = this.tickSubs.get(sym);
      if (handlers) for (const h of handlers) { try { h({ symbol: sym, quote, epoch }); } catch { /* handler */ } }
    }
  }

  private sendSubscribe(symbol: string) {
    this.enqueue({ ticks: symbol, subscribe: 1 });
  }

  /**
   * Souscrit au flux ticks d'un symbole. Le handler est ajouté même si la
   * connexion n'est pas encore ouverte (resouscription automatique à l'ouverture).
   * Retourne un désabonnement qui retire UNIQUEMENT ce handler.
   */
  async subscribeTicks(symbol: string, handler: TickHandler): Promise<TickUnsubscriber> {
    let set = this.tickSubs.get(symbol);
    if (!set) { set = new Set(); this.tickSubs.set(symbol, set); }
    set.add(handler);
    if (this.isOpen()) {
      try {
        await this.request({ ticks: symbol, subscribe: 1 });
      } catch (e) {
        set.delete(handler);
        if (set.size === 0) this.tickSubs.delete(symbol);
        throw e;
      }
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const s = this.tickSubs.get(symbol);
      if (!s) return;
      s.delete(handler);
      if (s.size === 0) this.forget(symbol);
    };
  }

  private forget(symbol: string) {
    this.tickSubs.delete(symbol);
    const id = this.subIds.get(symbol);
    this.subIds.delete(symbol);
    if (id && this.isOpen()) {
      try { this.enqueue({ forget: id }); } catch { /* socket fermé */ }
    }
  }

  /** Requête ponctuelle corrélée par req_id (timeout 15 s). */
  request<T extends Record<string, unknown> = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.ws || this.userClosed) {
        reject(new Error('Deriv WS : connexion non établie'));
        return;
      }
      const reqId = ++this.reqIdSeq;
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error('Deriv WS : délai de réponse dépassé'));
      }, 15000);
      this.pending.set(reqId, { resolve: resolve as (v: Record<string, unknown>) => void, reject, timer });
      this.enqueue(payload, reqId);
    });
  }

  /** Enfile un message ; l'envoi est sérialisé avec un espacement minimal. */
  private enqueue(payload: Record<string, unknown>, reqId?: number) {
    const id = reqId ?? ++this.reqIdSeq;
    this.sendQueue.push({ payload, reqId: id });
    this.flushQueue();
  }

  private flushQueue() {
    if (this.sendTimer || !this.isOpen() || this.sendQueue.length === 0) return;
    const wait = Math.max(0, this.lastSendAt + this.throttleMs - Date.now());
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      if (!this.isOpen()) return;
      const item = this.sendQueue.shift();
      if (!item) return;
      this.lastSendAt = Date.now();
      try { this.ws!.send(JSON.stringify({ ...item.payload, req_id: item.reqId })); } catch { /* socket fermé */ }
      if (this.sendQueue.length > 0) this.flushQueue();
    }, wait);
  }

  /** Abonne un callback appelé à CHAQUE reprise du socket (trou de données). */
  onReconnect(cb: () => void): TickUnsubscriber {
    this.reconnectCbs.add(cb);
    return () => { this.reconnectCbs.delete(cb); };
  }

  /** Fermeture définitive (aucune resouscription ni reconnexion ensuite). */
  dispose() {
    this.userClosed = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.sendTimer) { clearTimeout(this.sendTimer); this.sendTimer = null; }
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    this.sendQueue = [];
    this.tickSubs.clear();
    this.subIds.clear();
    this.reconnectCbs.clear();
    try { this.ws?.close(); } catch { /* déjà fermé */ }
    this.ws = null;
    this.connectPromise = null;
    this.everOpened = false;
  }
}

// Singleton par onglet (survit au remontage des composants / à l'HMR).
const g = globalThis as unknown as { __doncielDerivWs?: DerivWsClient };

export function getDerivWs(opts?: DerivWsOptions): DerivWsClient {
  return (g.__doncielDerivWs ??= new DerivWsClient(opts));
}

/** Réinitialise le singleton — usage exclusif des tests. */
export function resetDerivWsForTests() {
  g.__doncielDerivWs?.dispose();
  delete g.__doncielDerivWs;
}

export interface WsCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/**
 * Historique de chandeliers via le WS navigateur (ticks_history style candles).
 * `end` : epoch de la bougie la plus récente souhaitée (pagination rétrograde) ;
 * omis → page la plus récente. Plafond Deriv : 1 000 bougies par requête.
 */
export async function fetchCandlesViaWs(
  symbol: string,
  granularity: number,
  count: number,
  end?: number
): Promise<WsCandle[]> {
  const ws = getDerivWs();
  const payload: Record<string, unknown> = {
    ticks_history: symbol,
    style: 'candles',
    granularity,
    count: Math.min(Math.max(1, count), 1000),
    end: end ?? 'latest',
  };
  const res = await ws.request<{ candles?: Array<{ epoch: number | string; open: number | string; high: number | string; low: number | string; close: number | string }> }>(payload);
  const raw = res.candles ?? [];
  return raw.map((c) => ({
    time: Number(c.epoch),
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: 0,
  }));
}
