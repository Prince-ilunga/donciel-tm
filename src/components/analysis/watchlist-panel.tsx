"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Plus, Search, Star, X } from "lucide-react";
import { formatQuote, MARKET_DOT, MARKET_LABEL_KEY, type LiveQuote, type WatchItem } from "./shared";

// ═════════════════════════════════════════════════════════════
// Watchlist : favoris de l'utilisateur avec cotations temps réel
// (SSE Deriv public) + recherche et épinglage d'actifs.
// ═════════════════════════════════════════════════════════════

interface Instrument {
  symbol: string;
  displayName: string;
  market: string;
  marketName: string;
  isOpen: boolean;
  source: string;
}

interface WatchlistPanelProps {
  items: WatchItem[];
  selectedSymbol: string | null;
  tr: (key: string) => string;
  onSelect: (item: WatchItem) => void;
  onFavoritesChanged: () => void;
}

export function WatchlistPanel({ items, selectedSymbol, tr, onSelect, onFavoritesChanged }: WatchlistPanelProps) {
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [instrumentsLoading, setInstrumentsLoading] = useState(false);
  const [search, setSearch] = useState("");

  // ─── Cotations temps réel (1 connexion SSE par tranche de 10 symboles) ───
  const symbolsKey = useMemo(() => items.map((i) => i.symbol).join(","), [items]);

  useEffect(() => {
    const symbols = symbolsKey ? symbolsKey.split(",") : [];
    if (symbols.length === 0) return;
    const chunks: string[][] = [];
    for (let i = 0; i < symbols.length; i += 10) chunks.push(symbols.slice(i, i + 10));

    const sources = chunks.map((chunk) => {
      const es = new EventSource(`/api/broker/quotes?symbols=${encodeURIComponent(chunk.join(","))}`);
      es.addEventListener("quote", (e) => {
        try {
          const q = JSON.parse((e as MessageEvent).data) as {
            symbol: string;
            quote: number;
            epoch: number;
            pipSize?: number;
          };
          setQuotes((prev) => ({
            ...prev,
            [q.symbol]: { quote: q.quote, epoch: q.epoch, pipSize: q.pipSize },
          }));
        } catch {
          /* ignore */
        }
      });
      return es;
    });

    return () => sources.forEach((es) => es.close());
  }, [symbolsKey]);

  // ─── Favoris ──────────────────────────────────────────────
  const addFavorite = useCallback(
    async (symbol: string, displayName?: string, source?: string) => {
      try {
        const res = await fetch("/api/broker/watchlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ symbol, displayName, source }),
        });
        const data = await res.json();
        if (!res.ok) {
          toast.error(data.error || tr("brokerTestFail"));
          return false;
        }
        onFavoritesChanged();
        return true;
      } catch {
        toast.error(tr("brokerTestFail"));
        return false;
      }
    },
    [tr, onFavoritesChanged]
  );

  const removeFavorite = useCallback(
    async (symbol: string) => {
      try {
        const res = await fetch(`/api/broker/watchlist?symbol=${encodeURIComponent(symbol)}`, {
          method: "DELETE",
        });
        if (!res.ok) toast.error(tr("brokerTestFail"));
        else onFavoritesChanged();
      } catch {
        toast.error(tr("brokerTestFail"));
      }
    },
    [tr, onFavoritesChanged]
  );

  // ─── Instruments (dialogue d'ajout) ───────────────────────
  const loadInstruments = useCallback(async () => {
    setInstrumentsLoading(true);
    try {
      const res = await fetch("/api/broker/instruments");
      const data = await res.json();
      if (res.ok) setInstruments(data.instruments || []);
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setInstrumentsLoading(false);
    }
  }, [tr]);

  const openAddDialog = () => {
    setAddOpen(true);
    if (instruments.length === 0) loadInstruments();
  };

  const filteredInstruments = useMemo(() => {
    if (!search.trim()) return instruments.slice(0, 60);
    const q = search.trim().toLowerCase();
    return instruments
      .filter(
        (i) =>
          i.symbol.toLowerCase().includes(q) ||
          i.displayName.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [instruments, search]);

  const favoriteSymbols = useMemo(() => new Set(items.map((i) => i.symbol)), [items]);

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{tr("analysisWatchlist")}</CardTitle>
          <Button size="sm" variant="outline" onClick={openAddDialog} className="h-8">
            <Plus className="h-3.5 w-3.5 mr-1" />
            {tr("analysisAddFavorite")}
          </Button>
        </div>
        <CardDescription>
          {items.length} {tr("analysisFavorites").toLowerCase()}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0 flex-1 min-h-0">
        {items.length === 0 ? (
          <div className="h-full flex items-center justify-center py-8">
            <p className="text-sm text-muted-foreground text-center px-4">
              {tr("brokerNoFavorites")}
            </p>
          </div>
        ) : (
          <ScrollArea className="h-auto max-h-72 lg:h-full lg:max-h-none pr-2">
            <div className="space-y-1">
              {items.map((item) => {
                const q = quotes[item.symbol];
                const selected = selectedSymbol === item.symbol;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(item)}
                    onKeyDown={(e) => e.key === "Enter" && onSelect(item)}
                    className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors border ${
                      selected
                        ? "bg-primary/10 border-primary/40"
                        : "border-transparent hover:bg-muted/70"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        MARKET_DOT[
                          item.source === "TRADINGVIEW"
                            ? "tv"
                            : item.symbol.startsWith("cry")
                              ? "crypto"
                              : item.symbol.startsWith("R_") ||
                                  item.symbol.startsWith("1HZ") ||
                                  item.symbol.startsWith("BOOM") ||
                                  item.symbol.startsWith("CRASH")
                                ? "synthetic"
                                : "forex"
                            ]
                        }`}
                      aria-hidden
                    />
                    <span className="flex-1 min-w-0 truncate text-sm font-medium">
                      {item.displayName}
                    </span>
                    {item.source !== "DERIV" && (
                      <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 shrink-0">
                        TV
                      </Badge>
                    )}
                    <span className="text-sm font-mono tabular-nums text-right w-24 shrink-0">
                      {formatQuote(q)}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFavorite(item.symbol);
                      }}
                      className="text-muted-foreground/40 hover:text-red-500 transition-colors shrink-0"
                      title={tr("analysisDeleteAnalysis")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </CardContent>

      {/* Dialogue : recherche et épinglage d'actifs */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr("analysisAddFavorite")}</DialogTitle>
            <DialogDescription>{tr("brokerWatchlistDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr("analysisSearchAssets")}
                className="pl-9"
              />
            </div>
            {instrumentsLoading ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                {tr("brokerLoading")}
              </p>
            ) : (
              <ScrollArea className="h-72 rounded-md border">
                <div className="p-2 space-y-1">
                  {filteredInstruments.map((inst) => {
                    const fav = favoriteSymbols.has(inst.symbol);
                    return (
                      <div
                        key={inst.symbol}
                        className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 text-sm"
                      >
                        <span className="flex-1 min-w-0">
                          <span className="font-medium truncate block">{inst.displayName}</span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {inst.symbol}
                          </span>
                        </span>
                        <Badge variant="outline" className="text-[9px] hidden sm:inline shrink-0">
                          {MARKET_LABEL_KEY[inst.market]
                            ? tr(MARKET_LABEL_KEY[inst.market])
                            : inst.marketName || inst.market}
                        </Badge>
                        <span
                          className={`text-[10px] w-10 text-center shrink-0 ${
                            inst.isOpen ? "text-green-600" : "text-muted-foreground"
                          }`}
                        >
                          {inst.isOpen ? tr("analysisMarketOpen") : tr("analysisMarketClosed")}
                        </span>
                        <button
                          onClick={() => {
                            if (fav) removeFavorite(inst.symbol);
                            else addFavorite(inst.symbol, inst.displayName, inst.source);
                          }}
                          className={`transition-colors shrink-0 ${
                            fav ? "text-yellow-500" : "text-muted-foreground/40 hover:text-yellow-500"
                          }`}
                          title={tr("analysisAddFavorite")}
                        >
                          <Star className={`h-4 w-4 ${fav ? "fill-current" : ""}`} />
                        </button>
                      </div>
                    );
                  })}
                  {!instrumentsLoading && filteredInstruments.length === 0 && (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                      {tr("analysisSearchAssets")}
                    </p>
                  )}
                </div>
              </ScrollArea>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              {tr("brokerCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
