// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — moteur de données de marché.
// - Chargement initial + pagination historique cursor-based (param `end`).
// - Agrégation 1w/1mo depuis les bougies 1d.
// - Cache mémoire par (symbole, TF) — les segments déjà téléchargés
//   ne sont jamais re-téléchargés.
// - Temps réel via le flux SSE existant (/api/broker/quotes, Deriv).
//   Les ticks construisent/mettent à jour la bougie courante selon le TF.
// - Fusion sans doublons, ordre chronologique strict.
// ═════════════════════════════════════════════════════════════

import type { ChartCandle, FeedStatus, HistoryPage } from './types';
import { aggregate, mergeCandles, tfBucketStart, tfById, type TimeframeDef } from './timeframes';

const PAGE = 1000; // max par requête Deriv

// Cache partagé (survit aux remontages de composants, pas aux rechargements).
const g = globalThis as unknown as { __doncielChartCache?: Map<string, ChartCandle[]> };
const CACHE = (g.__doncielChartCache ??= new Map<string, ChartCandle[]>());

export interface FeedEvents {
  onStatus?: (status: FeedStatus, error?: string) => void;
  onHistory?: (candles: ChartCandle[], source: 'initial' | 'older') => void;
  onCandle?: (candle: ChartCandle, closed: boolean) => void;
}

export class DataFeed {
  readonly symbol: string;
  readonly tf: TimeframeDef;
  protected events: FeedEvents;
  private es: EventSource | null = null;
  /** Bougie courante en construction (temps réel). */
  private liveCandle: ChartCandle | null = null;
  protected inflight = 0;
  protected closed = false;
  /** true quand le début de l'historique a été atteint (plus rien à paginer). */
  private exhausted = false;

  constructor(symbol: string, tfSeconds: number, events: FeedEvents = {}) {
    this.symbol = symbol;
    this.tf = tfById(tfSecondsToId(tfSeconds)) ?? { id: String(tfSeconds), label: `${tfSeconds}s`, seconds: tfSeconds, derivGranularity: clampGranularity(tfSeconds) };
    this.events = events;
  }

  private key(): string {
    return `${this.symbol}|${this.tf.id}`;
  }

  /** Bougies actuellement connues (cache global). */
  get candles(): ChartCandle[] {
    return CACHE.get(this.key()) ?? [];
  }

  /** Début de l'historique atteint ? (plus aucune page antérieure à charger) */
  isExhausted(): boolean {
    return this.exhausted;
  }

  protected setStatus(s: FeedStatus, error?: string) {
    this.events.onStatus?.(s, error);
  }

  /** Multiplie la quantité demandée pour les TF agrégés (1w/1mo ← 1d). */
  private sourceCount(count: number): number {
    return this.tf.aggregateFrom ? Math.min(1000, Math.ceil(count * 2)) : count;
  }

  protected async fetchPage(end?: number, count = PAGE): Promise<HistoryPage> {
    const params = new URLSearchParams({
      symbol: this.symbol,
      granularity: String(this.tf.derivGranularity),
      count: String(count),
    });
    if (end) params.set('end', String(end));
    const res = await fetch(`/api/broker/candles?${params}`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Erreur ${res.status}`);
    }
    const data = await res.json();
    const raw: Array<ChartCandle> = data.candles ?? [];
    return { candles: this.postProcess(raw), exhausted: raw.length < Math.min(count, PAGE) };
  }

  /** Agrège (1w/1mo) puis déduplique le segment reçu. */
  protected postProcess(raw: ChartCandle[]): ChartCandle[] {
    let candles = raw;
    if (this.tf.aggregateFrom) candles = aggregate(raw, this.tf);
    // Validation + normalisation : epochs valides, OHLC cohérent, tri.
    candles = candles.filter(
      (c) => Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.high)
        && Number.isFinite(c.low) && Number.isFinite(c.close) && c.low <= c.high
    );
    return candles;
  }

  protected store(candles: ChartCandle[]) {
    const merged = mergeCandles(this.candles, candles);
    CACHE.set(this.key(), merged);
    return merged;
  }

  /** Chargement initial : segment le plus récent. */
  async loadInitial(count = 600): Promise<ChartCandle[]> {
    if (this.closed) return this.candles;
    this.setStatus('loading');
    try {
      this.inflight++;
      const page = await this.fetchPage(undefined, this.sourceCount(count));
      const all = this.store(page.candles);
      this.setStatus(page.exhausted ? 'ready' : 'ready');
      this.events.onHistory?.(all, 'initial');
      this.connectLive();
      return all;
    } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Erreur de chargement');
      return this.candles;
    } finally {
      this.inflight--;
    }
  }

  /**
   * Pagination historique : charge le segment précédent à partir de la
   * plus vieille bougie connue. Fusion sans doublons, sans reset du viewport
   * (le composant applique la mise à jour sans recadrer).
   */
  async loadOlder(): Promise<ChartCandle[]> {
    const existing = this.candles;
    if (this.closed || this.inflight > 0 || existing.length === 0) return existing;
    this.inflight++;
    this.setStatus('loading-history');
    try {
      // end = bougie source juste avant la plus vieille bougie TF connue.
      const oldest = existing[0].time;
      const srcSeconds = this.tf.aggregateFrom ?? this.tf.derivGranularity;
      const end = oldest - srcSeconds; // segment source strictement antérieur
      const page = await this.fetchPage(end, PAGE);
      const all = this.store(page.candles);
      const grew = all.length > existing.length;
      if (!grew) {
        // Rien de nouveau (début de données atteint) : on marque exhaust
        // et on ne re-notifie pas → évite toute boucle de pagination.
        this.exhausted = true;
        this.setStatus('ready');
        return all;
      }
      if (page.exhausted) this.exhausted = true;
      this.setStatus('ready');
      this.events.onHistory?.(all, 'older');
      return all;
    } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Erreur historique');
      return this.candles;
    } finally {
      this.inflight--;
    }
  }

  // ─── Temps réel (SSE) ────────────────────────────────────────

  protected connectLive() {
    if (this.closed || this.es) return;
    try {
      const es = new EventSource(`/api/broker/quotes?symbols=${encodeURIComponent(this.symbol)}`);
      es.addEventListener('open', () => this.setStatus('live'));
      es.addEventListener('hb', () => { if (!this.closed) this.setStatus('live'); });
      es.addEventListener('quote', (ev) => {
        if (this.closed) return;
        try {
          const q = JSON.parse((ev as MessageEvent).data) as { symbol: string; quote: number; epoch: number };
          if (q.symbol !== this.symbol || !Number.isFinite(q.quote)) return;
          this.applyTick(q.quote, q.epoch);
        } catch { /* tick ignoré */ }
      });
      es.addEventListener('error', () => {
        if (!this.closed) this.setStatus('ready'); // SSE reconnecte seul (navigateur)
      });
      this.es = es;
    } catch {
      // SSE indisponible : la charte reste utilisable en historique.
    }
  }

  /** Intègre un tick dans la bougie courante du TF (création si rollover). */
  protected applyTick(price: number, epochSec: number) {
    const bucket = tfBucketStart(epochSec, this.tf);
    const existing = this.candles;
    const last = existing[existing.length - 1];

    // Tick antérieur à la série connue (réponse d'abonnement Deriv, backfill
    // en cours de pagination) : ignoré SANS altérer la bougie live en cours.
    if (last && bucket < last.time && last.time !== bucket) return;

    if (this.liveCandle && this.liveCandle.time !== bucket) {
      // Bougie précédente clôturée.
      this.events.onCandle?.(this.liveCandle, true);
      this.liveCandle = null;
    }

    if (!this.liveCandle) {
      const known = last && last.time === bucket ? last : null;
      this.liveCandle = known
        ? { ...known }
        : {
            time: bucket,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: 0,
          };
    }
    const lc = this.liveCandle;
    lc.high = Math.max(lc.high, price);
    lc.low = Math.min(lc.low, price);
    lc.close = price;
    if (lc.volume !== undefined) lc.volume += 1;

    // Publie dans le cache (remplace la bougie du même bucket).
    const merged = this.candles;
    if (merged.length && merged[merged.length - 1].time === bucket) {
      merged[merged.length - 1] = { ...lc };
    } else if (!merged.length || bucket > merged[merged.length - 1].time) {
      merged.push({ ...lc });
    } else {
      // Tick antérieur (historique en cours de pagination) : ignoré.
      return;
    }
    this.events.onCandle?.({ ...lc }, false);
  }

  close() {
    this.closed = true;
    this.es?.close();
    this.es = null;
  }

  /** Vide le cache du couple (symbole, TF) — utilisé par « Réinitialiser ». */
  static invalidate(symbol: string, tfSeconds: number) {
    const tf = tfById(tfSecondsToId(tfSeconds));
    CACHE.delete(`${symbol}|${tf?.id ?? tfSeconds}`);
  }
}

function clampGranularity(sec: number): number {
  const ok = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];
  return ok.includes(sec) ? sec : 3600;
}

function tfSecondsToId(sec: number): string {
  const map: Record<number, string> = {
    60: '1m', 180: '3m', 300: '5m', 900: '15m', 1800: '30m', 3600: '1h',
    7200: '2h', 14400: '4h', 86400: '1d', 604800: '1w', 2592000: '1mo',
  };
  return map[sec] ?? `${sec}s`;
}
