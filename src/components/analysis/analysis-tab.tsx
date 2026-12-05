"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/stores/app-store";
import { t } from "@/lib/i18n";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CandlestickChart,
  Camera,
  Info,
  RefreshCw,
  ShieldCheck,
  MousePointerClick,
  Zap,
} from "lucide-react";

import { TradingViewChart } from "@/components/playbook/tradingview-chart";
import { DerivCandleChart, type DerivCandleChartHandle } from "./deriv-candle-chart";
import { WatchlistPanel } from "./watchlist-panel";
import { PositionsPanel, type BrokerAccountLite } from "./positions-panel";
import { AnalysesPanel, SaveAnalysisDialog, type AnalysisItem } from "./analyses-panel";
import { TradingTicket } from "./trading-ticket";
import { tradingviewSymbolFor, TF_OPTIONS, tfLabelFor } from "@/lib/broker/symbols";
import { formatQuote, type LiveQuote, type WatchItem } from "./shared";

// ═════════════════════════════════════════════════════════════
// Analyse de marché :
// - Watchlist temps réel avec favoris (Deriv + TradingView)
// - Double charte commutable : TradingView ↔ chandeliers Deriv
// - Positions en cours + analyses sauvegardées
// - Trading DTrader (Phase 3) : ticket avec double confirmation,
//   réservé aux tokens avec la permission « Commerce ».
// ═════════════════════════════════════════════════════════════

type ChartMode = "tv" | "deriv";

const DEFAULT_WATCHLIST: Array<{ symbol: string; displayName: string; source: string }> = [
  { symbol: "frxXAUUSD", displayName: "XAUUSD", source: "DERIV" },
  { symbol: "frxEURUSD", displayName: "EURUSD", source: "DERIV" },
  { symbol: "cryBTCUSD", displayName: "BTCUSD", source: "DERIV" },
  { symbol: "R_100", displayName: "Volatility 100", source: "DERIV" },
  { symbol: "NAS100", displayName: "NASDAQ 100", source: "TRADINGVIEW" },
];

function isDerivSymbol(symbol: string, source?: string): boolean {
  if (source === "DERIV") return true;
  if (source === "TRADINGVIEW" || symbol.includes(":")) return false;
  return /^(frx|cry|R_|1HZ|BOOM|CRASH|JD|STEP_IDX)/.test(symbol);
}

function tfLabelToGranularity(label: string | null): number | null {
  if (!label) return null;
  const s = label.trim().toUpperCase();
  let m = s.match(/^M(\d+)$/);
  if (m) return TF_OPTIONS.find((tf) => tf.label === s)?.value ?? 60 * Number(m[1]);
  m = s.match(/^H(\d+)$/);
  if (m) return TF_OPTIONS.find((tf) => tf.label === s)?.value ?? 3600 * Number(m[1]);
  if (/^D(1)?$/.test(s)) return 86400;
  if (/^W1?$/.test(s)) return 604800;
  return null;
}

export function AnalysisTab() {
  const { language, user } = useAppStore();
  const { resolvedTheme } = useTheme();
  const chartTheme: "light" | "dark" = resolvedTheme === "light" ? "light" : "dark";
  const tr = useCallback(
    (key: string) => t(language, key as Parameters<typeof t>[1]),
    [language]
  );

  // ─── Données ──────────────────────────────────────────────
  const [accounts, setAccounts] = useState<BrokerAccountLite[]>([]);
  const [favorites, setFavorites] = useState<WatchItem[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisItem[]>([]);
  const [selected, setSelected] = useState<WatchItem | null>(null);

  // ─── Charte ───────────────────────────────────────────────
  const [preferredMode, setPreferredMode] = useState<ChartMode>("deriv");
  const [granularity, setGranularity] = useState(3600);
  const [refreshKey, setRefreshKey] = useState(0);
  const [chartQuote, setChartQuote] = useState<(LiveQuote & { symbol: string }) | null>(null);
  const chartHandleRef = useRef<DerivCandleChartHandle | null>(null);

  // ─── Dialogues ────────────────────────────────────────────
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveNonce, setSaveNonce] = useState(0);
  const [pendingSnapshot, setPendingSnapshot] = useState<string | null>(null);
  const [bottomTab, setBottomTab] = useState("positions");
  const [positionsRefresh, setPositionsRefresh] = useState(0);

  // Comptes autorisant le trading DTrader (scope « Commerce »)
  const tradingAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        if (a.status !== "active") return false;
        const scopes = (a.scopes || "").split(",").map((s) => s.trim());
        return scopes.includes("trade") || scopes.includes("admin");
      }),
    [accounts]
  );

  // ─── Chargements ──────────────────────────────────────────
  const loadAccounts = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/accounts");
      const data = await res.json();
      if (res.ok) setAccounts(data.accounts || []);
    } catch {
      /* silencieux */
    }
  }, []);

  const loadAnalyses = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/analyses");
      const data = await res.json();
      if (res.ok) setAnalyses(data.analyses || []);
    } catch {
      /* silencieux */
    }
  }, []);

  const loadFavorites = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/watchlist");
      const data = await res.json();
      if (!res.ok) return;
      const items: WatchItem[] = data.items || [];
      setFavorites(items);

      // Watchlist par défaut (une seule fois par utilisateur)
      if (items.length === 0 && user) {
        const flag = `donciel:analysis-seeded:${user.id}`;
        if (!localStorage.getItem(flag)) {
          localStorage.setItem(flag, "1");
          for (const seed of DEFAULT_WATCHLIST) {
            await fetch("/api/broker/watchlist", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(seed),
            }).catch(() => null);
          }
          const again = await fetch("/api/broker/watchlist");
          const againData = await again.json();
          if (again.ok) {
            const seeded: WatchItem[] = againData.items || [];
            setFavorites(seeded);
            if (seeded.length > 0) {
              setSelected((prev) => prev ?? seeded[0]);
              toast.success(tr("analysisSeeding"));
            }
          }
        }
      } else {
        setSelected((prev) => prev ?? items[0] ?? null);
      }
    } catch {
      /* silencieux */
    }
  }, [user, tr]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await loadAccounts();
      await loadFavorites();
      await loadAnalyses();
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [loadAccounts, loadFavorites, loadAnalyses]);

  // ─── Mode effectif selon l'actif sélectionné ──────────────
  const canDeriv = !!selected && isDerivSymbol(selected.symbol, selected.source);
  const tvSymbol = useMemo(
    () => (selected ? tradingviewSymbolFor(selected.symbol) : null),
    [selected]
  );
  const canTv = !!tvSymbol;

  const effectiveMode: ChartMode | null = useMemo(() => {
    if (!selected) return null;
    if (preferredMode === "deriv") return canDeriv ? "deriv" : canTv ? "tv" : null;
    return canTv ? "tv" : canDeriv ? "deriv" : null;
  }, [selected, preferredMode, canDeriv, canTv]);

  const modeNote =
    selected && effectiveMode && effectiveMode !== preferredMode
      ? effectiveMode === "tv"
        ? tr("analysisDerivUnavailable")
        : tr("analysisTvUnavailable")
      : null;

  // Le cours n'est montré que si le symbole correspond (pas d'effet requis)
  const chartQuoteForSelected =
    chartQuote && selected && chartQuote.symbol === selected.symbol ? chartQuote : undefined;

  // ─── Actions ──────────────────────────────────────────────
  const handleSelect = useCallback((item: WatchItem) => {
    setSelected(item);
  }, []);

  const handleOpenAnalysis = useCallback((a: AnalysisItem) => {
    setSelected((prev) => {
      if (prev && prev.symbol === a.symbol) return prev;
      // Réutilise l'entrée de la watchlist si elle existe (displayName propre)
      const fav = favorites.find((f) => f.symbol === a.symbol);
      if (fav) return fav;
      return { id: a.id, symbol: a.symbol, displayName: a.symbol, source: "MANUAL", order: 0 };
    });
    const g = tfLabelToGranularity(a.timeframe);
    if (g) setGranularity(g);
  }, [favorites]);

  const handleSaveAnalysis = useCallback(() => {
    if (!selected) return;
    let snapshot: string | null = null;
    if (effectiveMode === "deriv") {
      try {
        snapshot = chartHandleRef.current?.takeScreenshot() ?? null;
      } catch {
        snapshot = null;
      }
    }
    setPendingSnapshot(snapshot);
    setSaveNonce((n) => n + 1);
    setSaveOpen(true);
  }, [selected, effectiveMode]);

  const tfOption = useMemo(
    () => TF_OPTIONS.find((tf) => tf.value === granularity) ?? TF_OPTIONS[4],
    [granularity]
  );

  // ─── Rendu ────────────────────────────────────────────────
  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1500px] mx-auto">
      {/* En-tête */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <CandlestickChart className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold">{tr("analysisTab")}</h1>
            <p className="text-sm text-muted-foreground max-w-2xl">{tr("analysisDesc")}</p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={cn(
            "shrink-0 self-start md:self-center",
            tradingAccounts.length > 0
              ? "bg-amber-600/10 text-amber-700 dark:text-amber-400 border-amber-600/30"
              : "bg-green-600/10 text-green-700 dark:text-green-400 border-green-600/30"
          )}
        >
          <ShieldCheck className="h-3 w-3 mr-1" />
          {tradingAccounts.length > 0 ? tr("tradeBadgeActive") : tr("analysisReadonlyBadge")}
        </Badge>
      </div>

      {/* Corps : watchlist + charte + panneaux */}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-4">
        {/* Watchlist */}
        <div className="min-w-0">
          <WatchlistPanel
            items={favorites}
            selectedSymbol={selected?.symbol ?? null}
            tr={tr}
            onSelect={handleSelect}
            onFavoritesChanged={() => {
              loadFavorites();
            }}
          />
        </div>

        {/* Colonne principale */}
        <div className="space-y-4 min-w-0">
          {/* Charte */}
          <Card className="overflow-hidden">
            <CardHeader className="pb-3">
              <div className="flex flex-col xl:flex-row xl:items-center gap-2 xl:gap-3">
                <div className="min-w-0 flex-1">
                  {selected ? (
                    <>
                      <CardTitle className="flex items-center gap-2 text-base flex-wrap">
                        <span className="truncate">{selected.displayName}</span>
                        <span className="text-xs text-muted-foreground font-mono">
                          {selected.symbol}
                        </span>
                      </CardTitle>
                      {effectiveMode === "deriv" && (
                        <CardDescription className="font-mono text-base font-semibold text-foreground tabular-nums">
                          {formatQuote(chartQuoteForSelected)}
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {tfLabelFor(granularity)}
                          </span>
                        </CardDescription>
                      )}
                    </>
                  ) : (
                    <CardDescription className="flex items-center gap-1.5">
                      <MousePointerClick className="h-3.5 w-3.5" />
                      {tr("analysisSelectSymbol")}
                    </CardDescription>
                  )}
                </div>

                {selected && (
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    {/* Commutateur de charte */}
                    <div className="flex rounded-lg border p-0.5 text-xs font-medium">
                      <button
                        onClick={() => setPreferredMode("deriv")}
                        disabled={!canDeriv}
                        className={cn(
                          "px-2.5 py-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                          effectiveMode === "deriv"
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {tr("analysisChartDeriv")}
                      </button>
                      <button
                        onClick={() => setPreferredMode("tv")}
                        disabled={!canTv}
                        className={cn(
                          "px-2.5 py-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                          effectiveMode === "tv"
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {tr("analysisChartTradingview")}
                      </button>
                    </div>

                    {/* Unité de temps (charte Deriv) */}
                    {effectiveMode === "deriv" && (
                      <div className="flex rounded-lg border p-0.5 text-[11px] font-mono">
                        {TF_OPTIONS.map((tf) => (
                          <button
                            key={tf.value}
                            onClick={() => setGranularity(tf.value)}
                            className={cn(
                              "px-1.5 py-1 rounded-md transition-colors",
                              granularity === tf.value
                                ? "bg-primary text-primary-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {tf.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Actions */}
                    {effectiveMode === "deriv" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => setRefreshKey((k) => k + 1)}
                        title={tr("analysisRefresh")}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      className="h-8"
                      onClick={handleSaveAnalysis}
                      title={tr("analysisSaveAnalysis")}
                    >
                      <Camera className="h-3.5 w-3.5 mr-1" />
                      <span className="hidden sm:inline">{tr("analysisSaveAnalysis")}</span>
                      <span className="sm:hidden">{tr("analysisCapture")}</span>
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {modeNote && (
                <div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground bg-muted/50 border rounded-md px-3 py-2">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  {modeNote}
                </div>
              )}
              <div className="h-[460px] rounded-md border overflow-hidden bg-muted/10 relative">
                {!selected ? (
                  <div className="h-full flex flex-col items-center justify-center gap-3 text-muted-foreground px-6 text-center">
                    <MousePointerClick className="h-8 w-8 opacity-40" />
                    <p className="text-sm">{tr("analysisSelectSymbol")}</p>
                  </div>
                ) : effectiveMode === "deriv" ? (
                  <DerivCandleChart
                    symbol={selected.symbol}
                    granularity={granularity}
                    theme={chartTheme}
                    refreshKey={refreshKey}
                    onQuote={(q) =>
                      setChartQuote({ symbol: q.symbol, quote: q.quote, epoch: q.epoch, pipSize: q.pipSize })
                    }
                    onReady={(handle) => {
                      chartHandleRef.current = handle;
                    }}
                  />
                ) : effectiveMode === "tv" && tvSymbol ? (
                  <TradingViewChart
                    symbol={tvSymbol}
                    interval={tfOption.tvInterval}
                    height={460}
                    theme={chartTheme}
                  />
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground px-6 text-center text-sm">
                    {tr("analysisTvUnavailable")}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Positions, Trading & Analyses */}
          <Tabs value={bottomTab} onValueChange={setBottomTab} className="space-y-3">
            <TabsList className="h-9">
              <TabsTrigger value="positions" className="text-xs px-3">
                {tr("analysisPositions")}
              </TabsTrigger>
              <TabsTrigger value="trade" className="text-xs px-3">
                <Zap className="h-3 w-3 mr-1" />
                {tr("tradeTab")}
              </TabsTrigger>
              <TabsTrigger value="analyses" className="text-xs px-3">
                {tr("analysisMyAnalyses")}
                {analyses.length > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 h-4">
                    {analyses.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="positions" className="mt-0">
              <PositionsPanel
                accounts={accounts}
                tr={tr}
                language={language}
                refreshSignal={positionsRefresh}
              />
            </TabsContent>
            <TabsContent value="trade" className="mt-0">
              <TradingTicket
                accounts={accounts}
                symbol={canDeriv ? selected?.symbol ?? null : null}
                displayName={canDeriv ? selected?.displayName ?? null : null}
                quote={chartQuoteForSelected?.quote ?? null}
                tr={tr}
                language={language}
                onExecuted={() => {
                  setPositionsRefresh((k) => k + 1);
                  setBottomTab("positions");
                }}
              />
            </TabsContent>
            <TabsContent value="analyses" className="mt-0">
              <AnalysesPanel
                analyses={analyses}
                currentSymbol={selected?.symbol ?? null}
                tr={tr}
                language={language}
                onOpen={handleOpenAnalysis}
                onRefresh={loadAnalyses}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Dialogue d'enregistrement d'analyse (remonté à chaque ouverture) */}
      {selected && (
        <SaveAnalysisDialog
          key={saveNonce}
          open={saveOpen}
          onOpenChange={setSaveOpen}
          symbol={selected.symbol}
          displayName={selected.displayName}
          defaultTfLabel={tfLabelFor(granularity)}
          snapshot={pendingSnapshot}
          tr={tr}
          onSaved={() => {
            loadAnalyses();
            setBottomTab("analyses");
          }}
        />
      )}
    </div>
  );
}
