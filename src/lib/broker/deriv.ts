import WebSocket from 'ws';
import type {
  BrokerCandle,
  BrokerConnectionTest,
  BrokerInstrument,
  BrokerPosition,
  BrokerClosedTrade,
  BrokerBalanceUpdate,
  BalanceCallback,
  BrokerTradeTicket,
  BrokerProposal,
  BrokerBuyResult,
  BrokerSellResult,
  QuoteCallback,
} from './types';
import { displayNameFor, normalizePair, DERIV_MARKETS_SHOWN } from './symbols';

// ═════════════════════════════════════════════════════════════
// Client API WebSocket Deriv.
// Ref: https://developers.deriv.com — wss://ws.derivws.com/websockets/v3
// - Lecture : quotes, candles, positions, profit_table, balance (temps réel).
// - Trading DTrader (Phase 3) : propose/buy/sell — uniquement si le token
//   possède le scope "trade" (Commerce). Jamais de MT5 via cette couche.
//   Chaque route serveur vérifie les scopes AVANT tout ordre.
// ═════════════════════════════════════════════════════════════

const WS_URL =
  process.env.DERIV_WS_URL ||
  `wss://ws.derivws.com/websockets/v3?app_id=${process.env.DERIV_APP_ID || '1089'}&l=FR&brand=deriv`;

export class DerivError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'DerivError';
  }
}

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Connexion WebSocket Deriv avec corrélation req_id et heartbeat ping.
 * Une instance = une connexion. Les routes API par requête créent leur
 * propre instance (stateless) ; le hub de cotations partage une instance
 * publique (sans token) pour le flux temps réel.
 */
export class DerivClient {
  private ws: WebSocket | null = null;
  private connecting: Promise<void> | null = null;
  private reqId = 1;
  private pending = new Map<number, PendingRequest>();
  private token: string | null;
  private authorized = false;
  private pingTimer: NodeJS.Timeout | null = null;
  private tickSubs = new Map<string, Set<QuoteCallback>>();
  private forgetTimer: NodeJS.Timeout | null = null;
  private balanceSubs = new Set<BalanceCallback>();
  // Scopes du token (remplis par authorize) : read, trading_information, trade…
  private scopes: string[] = [];
  private loginId: string | null = null;
  private accountCurrency: string | null = null;
  // Dernier code d'erreur renvoyé par l'API Deriv (ex: InvalidToken) —
  // réutilisé si la socket ferme avant que la promesse en attente ait reçu sa réponse.
  private lastDerivError: { code: string; message: string } | null = null;

  constructor(token: string | null = null) {
    this.token = token;
  }

  // ─── Connexion ──────────────────────────────────────────────

  private ensureConnection(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(this.ws);
    }
    if (!this.connecting) {
      this.connecting = this.open().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting.then(() => this.ws as WebSocket);
  }

  private open(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(WS_URL);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.terminate(); } catch { /* ignore */ }
          reject(new Error('Timeout de connexion à l\'API Deriv'));
        }
      }, 15000);

      ws.on('open', () => {
        clearTimeout(timeout);
        settled = true;
        this.ws = ws;
        this.startPing();
        resolve();
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          this.handleMessage(msg);
        } catch { /* message non JSON : ignoré */ }
      });

      ws.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          // Certaines implémentations émettent un ErrorEvent (pas une Error) :
          // on en tire toujours un Error lisible, jamais "[object ErrorEvent]".
          const msg =
            err instanceof Error
              ? err.message
              : err && typeof err === 'object' && 'message' in err
                ? String((err as { message?: unknown }).message)
                : 'Erreur WebSocket Deriv';
          reject(new Error(msg || 'Erreur WebSocket Deriv'));
        }
        this.teardown();
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Connexion Deriv fermée avant l\'ouverture'));
        }
        this.teardown();
      });
    });
  }

  private teardown(): void {
    this.ws = null;
    this.authorized = false;
    this.stopPing();
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      // Si Deriv a renvoyé une erreur typée avant la fermeture (ex: InvalidToken),
      // on la transmet — mieux qu'un "connexion interrompue" générique.
      if (this.lastDerivError) {
        p.reject(new DerivError(this.lastDerivError.code, this.lastDerivError.message));
      } else {
        p.reject(new Error('Connexion Deriv interrompue'));
      }
    }
    this.pending.clear();
    this.lastDerivError = null;
    this.tickSubs.clear();
    this.balanceSubs.clear();
    this.scopes = [];
    this.loginId = null;
    this.accountCurrency = null;
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      try { this.ws?.send(JSON.stringify({ ping: 1 })); } catch { /* ignore */ }
    }, 20000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  // ─── Messages ───────────────────────────────────────────────

  private handleMessage(msg: Record<string, unknown>): void {
    const reqId = msg.req_id as number | undefined;
    const err = msg.error as { code: string; message: string } | undefined;
    if (err?.code) this.lastDerivError = { code: err.code, message: err.message || 'Erreur Deriv' };

    // Réponse corrélée à une requête pending
    if (reqId !== undefined && this.pending.has(reqId)) {
      const p = this.pending.get(reqId) as PendingRequest;
      this.pending.delete(reqId);
      clearTimeout(p.timer);
      if (err) {
        p.reject(new DerivError(err.code, err.message));
      } else {
        p.resolve(msg);
      }
      return;
    }

    // Flux temps réel : mise à jour de solde (abonnement balance)
    if (msg.msg_type === 'balance' && msg.balance) {
      const b = msg.balance as { balance?: number | string; currency?: string; loginid?: string };
      if (b.balance !== undefined && b.balance !== null) {
        const update: BrokerBalanceUpdate = {
          balance: Number(b.balance),
          currency: b.currency || this.accountCurrency || 'USD',
          loginId: b.loginid || this.loginId || undefined,
        };
        for (const cb of this.balanceSubs) {
          try { cb(update); } catch { /* callback d'un client déconnecté : ignoré */ }
        }
      }
    }

    // Flux temps réel : tick (pas de req_id)
    if (msg.msg_type === 'tick' && msg.tick) {
      const tick = msg.tick as { symbol: string; quote: string; epoch: number; pip_size?: number };
      const subs = this.tickSubs.get(tick.symbol);
      if (subs) {
        const q = {
          symbol: tick.symbol,
          displayName: displayNameFor(tick.symbol),
          quote: parseFloat(tick.quote),
          epoch: tick.epoch,
          pipSize: tick.pip_size,
        };
        for (const cb of subs) {
          try { cb(q); } catch { /* callback d'un client déconnecté : ignoré */ }
        }
      }
    }
  }

  /** Envoie une requête JSON-RPC Deriv et attend la réponse corrélée. */
  private async request<T = Record<string, unknown>>(
    method: string,
    payload: Record<string, unknown> = {},
    timeoutMs = 15000
  ): Promise<T> {
    const ws = await this.ensureConnection();
    const req_id = this.reqId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id);
        reject(new Error(`Timeout de la requête Deriv (${method})`));
      }, timeoutMs);
      this.pending.set(req_id, {
        resolve: resolve as (v: Record<string, unknown>) => void,
        reject,
        timer,
      });
      try {
        ws.send(JSON.stringify({ [method]: 1, ...payload, req_id }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(req_id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  private async ensureAuthorized(): Promise<void> {
    if (this.authorized) return;
    if (!this.token) throw new DerivError('NoToken', 'Aucun token Deriv fourni');
    const res = await this.request<Record<string, unknown>>('authorize', {
      authorize: this.token,
    });
    const auth = res.authorize as
      | { loginid?: string; currency?: string; scopes?: string[]; balance?: number }
      | undefined;
    if (!auth) {
      throw new DerivError('AuthFailed', 'Autorisation Deriv échouée');
    }
    this.loginId = auth.loginid || null;
    this.accountCurrency = auth.currency || null;
    this.scopes = Array.isArray(auth.scopes) ? auth.scopes : [];
    this.authorized = true;
  }

  /** Le token autorise-t-il le trading DTrader (scope "trade" ou "admin") ? */
  hasTradingScope(): boolean {
    return this.scopes.includes('trade') || this.scopes.includes('admin');
  }

  /** Scopes du token (après authorize). */
  getScopes(): string[] {
    return [...this.scopes];
  }

  // ─── API publique (lecture) ─────────────────────────────────

  /** Test de connexion : authorize + balance. Lecture uniquement. */
  async testConnection(): Promise<BrokerConnectionTest> {
    try {
      await this.ensureAuthorized();
      // La réponse authorize contient loginid, currency, balance, is_virtual.
      const auth = await this.request<{
        authorize: { loginid: string; currency: string; balance: number; is_virtual: number };
      }>('authorize', { authorize: this.token });
      const a = auth.authorize;
      const scopes = Array.isArray(a?.scopes) ? (a.scopes as string[]) : [];
      return {
        ok: true,
        loginId: a?.loginid,
        currency: a?.currency,
        balance: typeof a?.balance === 'number' ? a.balance : undefined,
        isVirtual: a?.is_virtual === 1,
        scopes,
      };
    } catch (e) {
      const msg =
        e instanceof DerivError
          ? `${e.code}: ${e.message}`
          : e instanceof Error
            ? e.message
            : String(e);
      return { ok: false, error: msg };
    }
  }

  /** Liste des instruments tradables (forex, crypto, synthétiques). */
  async getInstruments(): Promise<BrokerInstrument[]> {
    const res = await this.request<{
      active_symbols?: Array<{
        symbol: string;
        display_name: string;
        market: string;
        market_display_name: string;
        exchange_is_open: number;
      }>;
    }>('active_symbols', { active_symbols: 'brief', product_type: 'basic' });

    return (res.active_symbols || [])
      .filter((s) => DERIV_MARKETS_SHOWN.includes(s.market))
      .map((s) => ({
        symbol: s.symbol,
        displayName: displayNameFor(s.symbol, s.display_name),
        market: s.market,
        marketName: s.market_display_name,
        isOpen: s.exchange_is_open === 1,
        source: 'DERIV' as const,
      }));
  }

  /**
   * Bougies OHLC via ticks_history. Granularité en secondes (60 → 86400).
   * `end` : epoch (secondes) du segment demandé — permet la pagination
   * historique cursor-based de DONCIEL CHART PRO. Absent → 'latest'.
   */
  async getCandles(symbol: string, granularity = 3600, count = 300, end?: number): Promise<BrokerCandle[]> {
    const res = await this.request<{ candles?: Array<{ epoch: number; open: string; high: string; low: string; close: string; volume?: string }> }>(
      'ticks_history',
      {
        ticks_history: symbol,
        adjust_start_time: 1,
        count: Math.min(Math.max(count, 60), 1000),
        end: typeof end === 'number' && Number.isFinite(end) && end > 0 ? Math.floor(end) : 'latest',
        style: 'candles',
        granularity,
      }
    );
    return (res.candles || [])
      .map((c) => ({
        time: c.epoch,
        open: parseFloat(c.open),
        high: parseFloat(c.high),
        low: parseFloat(c.low),
        close: parseFloat(c.close),
        volume: c.volume !== undefined ? parseFloat(c.volume) : undefined,
      }))
      // Tri défensif : ordre chronologique strict quel que soit le fournisseur.
      .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);
  }

  /**
   * Abonnement aux cotations temps réel. Retourne une fonction de
   * désabonnement. Quand tous les abonnés d'un symbole partent, la
   * souscription Deriv est libérée (forget_all ticks, différé 5 s).
   */
  async subscribeQuotes(symbols: string[], cb: QuoteCallback): Promise<() => void> {
    await this.ensureConnection();
    const offs: Array<() => void> = [];

    for (const symbol of symbols) {
      let set = this.tickSubs.get(symbol);
      const firstSubscriber = !set || set.size === 0;
      if (!set) {
        set = new Set();
        this.tickSubs.set(symbol, set);
      }
      set.add(cb);

      if (firstSubscriber) {
        try {
          await this.request('ticks', { ticks: symbol, subscribe: 1 });
        } catch (e) {
          set.delete(cb);
          if (set.size === 0) this.tickSubs.delete(symbol);
          throw e;
        }
      }

      offs.push(() => {
        const s = this.tickSubs.get(symbol);
        if (!s) return;
        s.delete(cb);
        if (s.size === 0) {
          this.tickSubs.delete(symbol);
          // Désabonnement différé : évite un forget_all si un autre client
          // s'abonne à nouveau immédiatement.
          if (this.forgetTimer) clearTimeout(this.forgetTimer);
          this.forgetTimer = setTimeout(() => {
            if (this.tickSubs.size === 0) {
              try { this.ws?.send(JSON.stringify({ forget_all: 'ticks' })); } catch { /* ignore */ }
            }
          }, 5000);
          this.forgetTimer.unref?.();
        }
      });
    }

    return () => offs.forEach((off) => off());
  }

  /** Positions ouvertes (portfolio), enrichies via proposal_open_contract. */
  async getPositions(): Promise<BrokerPosition[]> {
    await this.ensureAuthorized();
    const res = await this.request<{
      portfolio?: { contracts?: Array<{ contract_id: number; symbol: string; contract_type: string; buy_price: number; payout?: number; currency: string; purchase_time: number; expiry_time?: number; longcode?: string }> };
    }>('portfolio', { portfolio: 1 });
    const contracts = res.portfolio?.contracts || [];

    const enriched = await Promise.all(
      contracts.slice(0, 20).map(async (c) => {
        try {
          const poc = await this.request<{ proposal_open_contract?: { entry_spot?: string; current_spot?: string; profit?: number } }>(
            'proposal_open_contract',
            { proposal_open_contract: 1, contract_id: c.contract_id }
          );
          return { contract: c, poc: poc.proposal_open_contract };
        } catch {
          return { contract: c, poc: null };
        }
      })
    );

    return enriched.map(({ contract: c, poc }) => ({
      positionId: String(c.contract_id),
      symbol: c.symbol,
      displayName: displayNameFor(c.symbol),
      direction: directionFor(c.contract_type),
      type: c.contract_type,
      stake: c.buy_price,
      payout: c.payout,
      entrySpot: poc?.entry_spot ? parseFloat(poc.entry_spot) : undefined,
      currentSpot: poc?.current_spot ? parseFloat(poc.current_spot) : undefined,
      profit: poc?.profit ?? undefined,
      currency: c.currency,
      openTime: c.purchase_time,
      expiryTime: c.expiry_time,
      longcode: c.longcode,
    }));
  }

  /** Balance du compte. */
  async getBalance(): Promise<{ balance: number; currency: string } | null> {
    await this.ensureAuthorized();
    const res = await this.request<{ balance?: { balance?: number; currency?: string } }>('balance', { balance: 1 });
    if (typeof res.balance?.balance === 'number') {
      return { balance: res.balance.balance, currency: res.balance.currency || 'USD' };
    }
    return null;
  }

  /**
   * Solde EN DIRECT (abonnement balance, mises à jour à chaque transaction).
   * Retourne une fonction de désabonnement (forget_all balance).
   */
  async subscribeBalance(cb: BalanceCallback): Promise<() => void> {
    await this.ensureAuthorized();
    this.balanceSubs.add(cb);
    try {
      await this.request('balance', { balance: 1, subscribe: 1 });
    } catch (e) {
      this.balanceSubs.delete(cb);
      throw e;
    }
    let off = false;
    return () => {
      if (off) return;
      off = true;
      this.balanceSubs.delete(cb);
      if (this.balanceSubs.size === 0) {
        try { this.ws?.send(JSON.stringify({ forget_all: 'balance' })); } catch { /* ignore */ }
      }
    };
  }

  /**
   * Trades clôturés (profit_table), enrichis avec entry/exit réels via
   * proposal_open_contract — pour l'import auto dans le journal.
   */
  async getClosedTrades(limit = 50): Promise<BrokerClosedTrade[]> {
    await this.ensureAuthorized();
    const res = await this.request<{
      profit_table?: { transactions?: Array<{
        transaction_id: number;
        contract_id: number;
        symbol: string;
        contract_type: string;
        buy_price: number;
        sell_price: number;
        payout?: number;
        profit: number;
        purchase_time: number;
        sell_time: number;
        longcode?: string;
        currency?: string;
      }> };
    }>('profit_table', { profit_table: 1, description: 1, limit: Math.min(limit, 100), sort: 'latest' });
    const transactions = res.profit_table?.transactions || [];

    const enriched = await Promise.all(
      transactions.map(async (t) => {
        try {
          const poc = await this.request<{ proposal_open_contract?: { entry_spot?: string; exit_tick?: string } }>(
            'proposal_open_contract',
            { proposal_open_contract: 1, contract_id: t.contract_id }
          );
          return { t, poc: poc.proposal_open_contract };
        } catch {
          return { t, poc: null };
        }
      })
    );

    return enriched.map(({ t, poc }) => ({
      positionId: String(t.contract_id),
      symbol: t.symbol,
      displayName: displayNameFor(t.symbol),
      direction: directionFor(t.contract_type),
      type: t.contract_type,
      entryPrice: poc?.entry_spot ? parseFloat(poc.entry_spot) : t.buy_price,
      exitPrice: poc?.exit_tick ? parseFloat(poc.exit_tick) : null,
      pnl: t.profit,
      stake: t.buy_price,
      currency: t.currency,
      purchaseTime: t.purchase_time,
      sellTime: t.sell_time,
      longcode: t.longcode,
    }));
  }

  // ─── Trading DTrader (Phase 3 — requiert le scope "trade") ─────

  /**
   * Aperçu d'un contrat : demande de prix (proposal). Aucun ordre placé.
   * - Multiplicateurs : MULTUP/MULTDOWN + multiplier, SL/TP optionnels.
   * - Options : CALL/PUT + durée (ticks ou minutes).
   */
  async proposeContract(ticket: BrokerTradeTicket): Promise<BrokerProposal> {
    await this.ensureAuthorized();
    const payload = this.buildProposalPayload(ticket);
    const res = await this.request<{
      proposal?: {
        id: string;
        ask_price: number;
        payout?: number;
        spot?: number;
        longcode?: string;
        commission?: number;
        currency?: string;
      };
    }>('proposal', payload);
    const p = res.proposal;
    if (!p?.id) throw new DerivError('NoProposal', 'Aucun prix disponible pour ce contrat');
    return {
      proposalId: p.id,
      askPrice: Number(p.ask_price),
      payout: Number(p.payout || 0),
      spotPrice: Number(p.spot || 0),
      currency: p.currency || ticket.currency,
      longcode: p.longcode || '',
      commission: p.commission !== undefined ? Number(p.commission) : undefined,
    };
  }

  /**
   * Exécution d'un ordre : propose (prix frais) puis buy immédiatement.
   * Le scope "trade" est requis côté Deriv — une erreur claire est levée sinon.
   */
  async buyContract(ticket: BrokerTradeTicket): Promise<BrokerBuyResult> {
    await this.ensureAuthorized();
    if (!this.hasTradingScope()) {
      throw new DerivError(
        'PermissionDenied',
        'Ce token n\'a pas la permission "Commerce" (trading). Crée un token API Deriv avec l\'autorisation "Commerce" activée.'
      );
    }
    const proposal = await this.proposeContract(ticket);
    const res = await this.request<{
      buy?: {
        contract_id: number;
        transaction_id?: number;
        buy_price: number;
        payout?: number;
        purchase_time?: number;
        longcode?: string;
        balance_after?: number;
        start_time?: number;
      };
    }>('buy', { buy: proposal.proposalId, price: proposal.askPrice });
    const b = res.buy;
    if (!b?.contract_id) throw new DerivError('BuyFailed', 'L\'exécution de l\'ordre a échoué');
    return {
      contractId: String(b.contract_id),
      transactionId: b.transaction_id ? String(b.transaction_id) : undefined,
      buyPrice: Number(b.buy_price),
      payout: Number(b.payout || proposal.payout || 0),
      purchaseTime: b.purchase_time,
      longcode: b.longcode || proposal.longcode,
      balanceAfter: b.balance_after !== undefined ? Number(b.balance_after) : undefined,
      startTime: b.start_time,
      symbol: ticket.symbol,
      contractType: ticket.contractType,
    };
  }

  /** Clôture anticipée d'un contrat ouvert (sell at market, price = 0). */
  async sellContract(contractId: string): Promise<BrokerSellResult> {
    await this.ensureAuthorized();
    if (!this.hasTradingScope()) {
      throw new DerivError(
        'PermissionDenied',
        'Ce token n\'a pas la permission "Commerce" (trading). Crée un token API Deriv avec l\'autorisation "Commerce" activée.'
      );
    }
    const res = await this.request<{
      sell?: { sold_for: number; contract_id?: number; balance_after?: number };
    }>('sell', { sell: Number(contractId), price: 0 });
    const s = res.sell;
    if (!s) throw new DerivError('SellFailed', 'La clôture du contrat a échoué');
    return {
      contractId,
      sellPrice: Number(s.sold_for || 0),
      balanceAfter: s.balance_after !== undefined ? Number(s.balance_after) : undefined,
    };
  }

  /** Construit le payload proposal selon le type de contrat. */
  private buildProposalPayload(ticket: BrokerTradeTicket): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      proposal: 1,
      amount: ticket.stake,
      basis: 'stake',
      contract_type: ticket.contractType,
      currency: ticket.currency,
      symbol: ticket.symbol,
    };
    if (ticket.contractType === 'MULTUP' || ticket.contractType === 'MULTDOWN') {
      payload.multiplier = ticket.multiplier;
      if (ticket.dealCancellation) payload.deal_cancellation = 1;
      if (ticket.stopLoss !== undefined && ticket.takeProfit !== undefined) {
        payload.limit_order = {
          stop_loss: ticket.stopLoss,
          take_profit: ticket.takeProfit,
        };
      }
    } else {
      payload.duration = ticket.duration;
      payload.duration_unit = ticket.durationUnit || 't';
    }
    return payload;
  }

  close(): void {
    this.stopPing();
    if (this.forgetTimer) clearTimeout(this.forgetTimer);
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    this.authorized = false;
  }
}

/** CALL/UP/MULTUP → LONG ; PUT/DOWN/MULTDOWN → SHORT ; sinon LONG. */
export function directionFor(contractType: string): 'LONG' | 'SHORT' {
  const t = (contractType || '').toUpperCase();
  if (t === 'PUT' || t === 'DOWN' || t === 'MULTDOWN') return 'SHORT';
  return 'LONG';
}

// ═════════════════════════════════════════════════════════════
// Hub partagé des cotations publiques (sans token) pour le flux SSE.
// Survit au hot-reload grâce à globalThis. Ref-count + idle disconnect.
// ═════════════════════════════════════════════════════════════

interface QuoteHub {
  client: DerivClient | null;
  refCount: number;
  idleTimer: NodeJS.Timeout | null;
}

const g = globalThis as unknown as { __derivQuoteHub?: QuoteHub };

function getHub(): QuoteHub {
  if (!g.__derivQuoteHub) {
    g.__derivQuoteHub = { client: null, refCount: 0, idleTimer: null };
  }
  return g.__derivQuoteHub;
}

/**
 * Acquiert une souscription aux cotations publiques Deriv.
 * Retourne une fonction de release (décrémente le ref-count).
 */
export async function acquirePublicQuotes(
  symbols: string[],
  cb: QuoteCallback
): Promise<() => void> {
  const hub = getHub();
  if (hub.idleTimer) {
    clearTimeout(hub.idleTimer);
    hub.idleTimer = null;
  }
  if (!hub.client) {
    hub.client = new DerivClient(null); // public, sans token
  }
  const client = hub.client;
  const unsub = await client.subscribeQuotes(symbols, cb);
  hub.refCount++;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    try { unsub(); } catch { /* ignore */ }
    hub.refCount = Math.max(0, hub.refCount - 1);
    if (hub.refCount === 0) {
      // Déconnexion différée si personne ne réutilise le hub.
      hub.idleTimer = setTimeout(() => {
        hub.client?.close();
        hub.client = null;
      }, 60000);
      hub.idleTimer.unref?.();
    }
  };
}

/** Fabrique un client authentifié par requête (test, positions, sync). */
export function createAccountClient(token: string): DerivClient {
  return new DerivClient(token);
}
