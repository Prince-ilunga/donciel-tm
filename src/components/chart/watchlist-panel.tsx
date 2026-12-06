"use client";

// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — panneau latéral : recherche d'actifs, favoris
// (persistés via /api/broker/watchlist), cotations temps réel via le
// WS navigateur partagé (option A) ; repli SSE serveur historique
// si le WS est indisponible.
// ═════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react';
import { getDerivWs } from '@/lib/chart/derivWs';
import { Search, Star, X, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '@/stores/app-store';
import { useChartStore } from '@/stores/chart-store';
import type { BrokerInstrument } from '@/lib/broker/types';

interface WatchRow {
  symbol: string;
  displayName: string;
  price?: number;
  dir?: 'up' | 'down';
  marketName?: string;
  isOpen?: boolean;
}

interface QuoteEvent {
  symbol: string;
  displayName?: string;
  quote: number;
  epoch: number;
}

/** Cache d'instruments partagé (5 min) — lu de façon synchrone. */
function readInstrumentsCache(): BrokerInstrument[] | null {
  const g = globalThis as unknown as { __doncielInstruments?: { instruments: BrokerInstrument[]; fetchedAt: number } };
  const cached = g.__doncielInstruments;
  return cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000 ? cached.instruments : null;
}

export function WatchlistPanel({ onClose }: { onClose?: () => void }) {
  const language = useAppStore((s) => s.language);
  const lang = language === 'en' ? 'en' : 'fr';
  const symbol = useChartStore((s) => s.symbol);
  const setSymbol = useChartStore((s) => s.setSymbol);

  const [instruments, setInstruments] = useState<BrokerInstrument[]>(() => readInstrumentsCache() ?? []);
  const [loading, setLoading] = useState(() => readInstrumentsCache() === null);
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState<Array<{ symbol: string; displayName: string }>>([]);
  const [quotes, setQuotes] = useState<Map<string, { price: number; dir: 'up' | 'down' }>>(new Map());
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const disposersRef = useRef<Array<() => void>>([]);

  // Instruments (cache 5 min, même clé que la toolbar)
  useEffect(() => {
    if (readInstrumentsCache()) return; // cache frais : état déjà initialisé
    fetch('/api/broker/instruments')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => {
        const list: BrokerInstrument[] = data.instruments ?? [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).__doncielInstruments = { instruments: list, fetchedAt: Date.now() };
        setInstruments(list);
      })
      .catch(() => setInstruments([]))
      .finally(() => setLoading(false));
  }, []);

  // Favoris
  const loadFavorites = () => {
    fetch('/api/broker/watchlist')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((data) => setFavorites(data.items ?? []))
      .catch(() => setFavorites([]));
  };
  useEffect(loadFavorites, []);

  const toggleFavorite = (row: { symbol: string; displayName: string }) => {
    const isFav = favorites.some((f) => f.symbol === row.symbol);
    if (isFav) {
      fetch(`/api/broker/watchlist?symbol=${encodeURIComponent(row.symbol)}`, { method: 'DELETE' })
        .then(() => loadFavorites())
        .catch(() => {});
    } else {
      fetch('/api/broker/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: row.symbol, displayName: row.displayName, source: 'DERIV' }),
      })
        .then(() => loadFavorites())
        .catch(() => {});
    }
  };

  // Abonnement SSE aux 10 premiers symboles visibles (limite serveur).
  const visibleSymbols = useMemo(() => {
    const base = showOnlyFavorites
      ? favorites.map((f) => f.symbol)
      : [...favorites.map((f) => f.symbol), symbol, ...instruments.filter((i) => i.isOpen).slice(0, 40).map((i) => i.symbol)];
    const uniq = [...new Set(base)];
    return uniq.slice(0, 10);
  }, [favorites, instruments, showOnlyFavorites, symbol]);

  useEffect(() => {
    esRef.current?.close();
    esRef.current = null;
    disposersRef.current.forEach((d) => d());
    disposersRef.current = [];
    if (visibleSymbols.length === 0) return;
    let cancelled = false;
    const applyQuote = (sym: string, quote: number) => {
      setQuotes((prev) => {
        const next = new Map(prev);
        const old = prev.get(sym);
        next.set(sym, { price: quote, dir: old ? (quote > old.price ? 'up' : quote < old.price ? 'down' : old.dir) : 'up' });
        return next;
      });
    };
    // Flux navigateur direct (WS public Deriv, connexion partagée avec la
    // charte) ; repli sur le SSE serveur historique si le WS est indisponible.
    // Tant que ni l'un ni l'autre n'ont fourni de cotation (réseau filtrant,
    // relais serveur 520…), polling léger de prix réels « Marchés publics ».
    let external = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
    const pollQuotes = async () => {
      if (cancelled || external) return;
      for (const sym of visibleSymbols.slice(0, 6)) {
        if (cancelled || external) return;
        try {
          const res = await fetch(`/api/market/candles?symbol=${encodeURIComponent(sym)}&granularity=60&count=2`);
          if (!res.ok) continue;
          const data = (await res.json()) as { candles?: Array<{ close: number }> };
          const last = data.candles?.[data.candles.length - 1];
          if (Number.isFinite(last?.close)) applyQuote(sym, last.close as number);
        } catch { /* ignoré : cycle suivant */ }
      }
    };
    void pollQuotes();
    pollTimer = setInterval(() => void pollQuotes(), 15000);
    void (async () => {
      try {
        const ws = getDerivWs();
        await ws.connect(5000);
        if (cancelled) return;
        external = true;
        stopPoll();
        const disposers = await Promise.all(
          visibleSymbols.map((sym) => ws.subscribeTicks(sym, (t) => applyQuote(t.symbol, t.quote)))
        );
        if (cancelled) { disposers.forEach((d) => d()); return; }
        disposersRef.current = disposers;
      } catch {
        if (cancelled) return;
        const es = new EventSource(`/api/broker/quotes?symbols=${encodeURIComponent(visibleSymbols.join(','))}`);
        esRef.current = es;
        es.addEventListener('quote', (ev) => {
          try {
            const q = JSON.parse((ev as MessageEvent).data) as QuoteEvent;
            if (!q?.symbol || !Number.isFinite(q.quote)) return;
            external = true;
            stopPoll();
            applyQuote(q.symbol, q.quote);
          } catch { /* ignore */ }
        });
      }
    })();
    return () => {
      cancelled = true;
      stopPoll();
      disposersRef.current.forEach((d) => d());
      disposersRef.current = [];
      esRef.current?.close();
      esRef.current = null;
    };
  }, [visibleSymbols]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = showOnlyFavorites ? [] : instruments;
    const rows: WatchRow[] = [];
    if (q) {
      instruments
        .filter((i) => i.symbol.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q))
        .slice(0, 80)
        .forEach((i) => rows.push({ symbol: i.symbol, displayName: i.displayName, marketName: i.marketName, isOpen: i.isOpen }));
    } else {
      favorites.forEach((f) => rows.push({ symbol: f.symbol, displayName: f.displayName }));
      instruments.filter((i) => i.isOpen).slice(0, 60).forEach((i) => rows.push({ symbol: i.symbol, displayName: i.displayName, marketName: i.marketName, isOpen: i.isOpen }));
    }
    void base;
    return rows;
  }, [instruments, favorites, query, showOnlyFavorites]);

  return (
    <div className="flex flex-col h-full border-l border-border bg-background" data-testid="chart-watchlist">
      <div className="flex items-center justify-between p-2 border-b border-border">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {lang === 'fr' ? 'Watchlist' : 'Watchlist'}
        </h3>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowOnlyFavorites((v) => !v)}
            className={`p-1 rounded-md transition-colors ${showOnlyFavorites ? 'text-amber-400' : 'text-muted-foreground hover:text-foreground'}`}
            title={lang === 'fr' ? 'Mes favoris' : 'My favorites'}
          >
            <Star className={`w-3.5 h-3.5 ${showOnlyFavorites ? 'fill-amber-400' : ''}`} />
          </button>
          {onClose && (
            <button onClick={onClose} className="p-1 rounded-md text-muted-foreground hover:text-foreground lg:hidden" title="Fermer">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="p-2 border-b border-border">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            placeholder={lang === 'fr' ? 'Rechercher un actif…' : 'Search a symbol…'}
            className="h-8 pl-8 text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <ScrollArea className="flex-1">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {lang === 'fr' ? 'Chargement…' : 'Loading…'}
          </div>
        ) : (
          <div className="py-1">
            {filtered.map((row) => {
              const q = quotes.get(row.symbol);
              const isFav = favorites.some((f) => f.symbol === row.symbol);
              const isCurrent = row.symbol === symbol;
              return (
                <div
                  key={row.symbol}
                  className={`group flex items-center gap-2 px-2.5 py-1.5 text-sm cursor-pointer transition-colors ${
                    isCurrent ? 'bg-accent' : 'hover:bg-accent/60'
                  }`}
                  onClick={() => setSymbol(row.symbol, row.displayName)}
                >
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleFavorite(row); }}
                    className={`shrink-0 ${isFav ? 'text-amber-400' : 'text-muted-foreground/40 opacity-0 group-hover:opacity-100'} hover:text-amber-400`}
                    title={lang === 'fr' ? 'Favori' : 'Favorite'}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium leading-tight">{row.displayName}</div>
                    <div className="text-[10px] text-muted-foreground truncate">{row.marketName ?? row.symbol}</div>
                  </div>
                  <div className="text-right shrink-0">
                    {q ? (
                      <>
                        <div className={`font-mono text-xs leading-tight ${q.dir === 'up' ? 'text-green-500' : 'text-red-500'}`}>
                          {formatQuotePrice(q.price)}
                        </div>
                        <div className={`text-[10px] leading-tight ${q.dir === 'up' ? 'text-green-500/80' : 'text-red-500/80'}`}>
                          {q.dir === 'up' ? '▲' : '▼'}
                        </div>
                      </>
                    ) : (
                      <Badge variant="secondary" className="text-[9px] h-4 px-1">
                        {row.isOpen === false ? (lang === 'fr' ? 'Fermé' : 'Closed') : '—'}
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}
            {!loading && filtered.length === 0 && (
              <div className="text-xs text-muted-foreground text-center py-6 px-3">
                {showOnlyFavorites
                  ? (lang === 'fr' ? 'Aucun favori — cliquez sur ☆ pour en ajouter.' : 'No favorites — click ☆ to add.')
                  : (lang === 'fr' ? 'Aucun résultat' : 'No result')}
              </div>
            )}
          </div>
        )}
      </ScrollArea>
      <div className="p-2 border-t border-border text-[10px] text-muted-foreground">
        {lang === 'fr'
          ? 'Cotations temps réel Deriv (flux SSE). Les actifs TradingView sont listés sans flux de prix.'
          : 'Real-time Deriv quotes (SSE). TradingView symbols are listed without price feed.'}
      </div>
    </div>
  );
}

function formatQuotePrice(price: number): string {
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 10) return price.toFixed(3);
  if (abs >= 1) return price.toFixed(4);
  return price.toPrecision(6);
}
