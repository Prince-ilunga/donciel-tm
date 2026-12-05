"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/stores/app-store";
import { t } from "@/lib/i18n";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Landmark,
  Plus,
  RefreshCw,
  Trash2,
  Star,
  Search,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  CircleDot,
  Download,
  CandlestickChart,
  Circle,
} from "lucide-react";

// ─── Types ─────────────────────────────────────────────────────────
interface BrokerAccount {
  id: string;
  platform: string;
  label: string;
  status: string;
  lastError: string | null;
  currency: string | null;
  balance: number | null;
  equity: number | null;
  scopes: string | null;
  isVirtual: boolean;
  lastSyncAt: string | null;
  createdAt: string;
  _count?: { trades: number };
}

interface WatchlistItem {
  id: string;
  symbol: string;
  displayName: string;
  source: string;
  order: number;
}

interface DerivInstrument {
  symbol: string;
  displayName: string;
  market: string;
  marketName: string;
  isOpen: boolean;
  source: string;
}

interface Analysis {
  id: string;
  symbol: string;
  title: string | null;
  timeframe: string | null;
  direction: string | null;
  createdAt: string;
}

const MARKET_LABEL: Record<string, string> = {
  forex: "brokerMarketForex",
  cryptocurrency: "brokerMarketCrypto",
  synthetic_index: "brokerMarketSynthetic",
};

// ─── Component ─────────────────────────────────────────────────────
export function BrokerTab() {
  const { language } = useAppStore();
  const tr = useCallback(
    (key: string) => t(language, key as Parameters<typeof t>[1]),
    [language]
  );

  // Comptes
  const [accounts, setAccounts] = useState<BrokerAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [labelInput, setLabelInput] = useState("Deriv");
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // Watchlist
  const [favorites, setFavorites] = useState<WatchlistItem[]>([]);
  const [instruments, setInstruments] = useState<DerivInstrument[]>([]);
  const [instrumentsLoading, setInstrumentsLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [tvSymbol, setTvSymbol] = useState("");

  // Analyses
  const [analyses, setAnalyses] = useState<Analysis[]>([]);

  // Soldes EN DIRECT (SSE par compte actif)
  const [liveBalances, setLiveBalances] = useState<Record<string, { balance: number; currency: string }>>({});

  // ─── Data fetching ───────────────────────────────────────────────
  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const res = await fetch("/api/broker/accounts");
      const data = await res.json();
      if (res.ok) setAccounts(data.accounts || []);
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setAccountsLoading(false);
    }
  }, [tr]);

  const loadWatchlist = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/watchlist");
      const data = await res.json();
      if (res.ok) setFavorites(data.items || []);
    } catch { /* silencieux */ }
  }, []);

  const loadAnalyses = useCallback(async () => {
    try {
      const res = await fetch("/api/broker/analyses");
      const data = await res.json();
      if (res.ok) setAnalyses(data.analyses || []);
    } catch { /* silencieux */ }
  }, []);

  useEffect(() => {
    loadAccounts();
    loadWatchlist();
    loadAnalyses();
  }, [loadAccounts, loadWatchlist, loadAnalyses]);

  // ─── Solde en direct : un flux SSE par compte actif ──────────────
  const activeAccountIds = useMemo(
    () => accounts.filter((a) => a.status === "active").map((a) => a.id).join(","),
    [accounts]
  );
  useEffect(() => {
    if (!activeAccountIds) return;
    const ids = activeAccountIds.split(",");
    const sources: EventSource[] = [];
    for (const id of ids) {
      const es = new EventSource(`/api/broker/accounts/${id}/balance-stream`);
      es.addEventListener("balance", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { balance: number; currency: string };
          setLiveBalances((prev) => ({ ...prev, [id]: { balance: data.balance, currency: data.currency } }));
        } catch { /* ignore */ }
      });
      es.addEventListener("error", () => es.close());
      sources.push(es);
    }
    return () => sources.forEach((es) => es.close());
  }, [activeAccountIds]);

  // ─── Actions ─────────────────────────────────────────────────────
  const handleAddAccount = async () => {
    if (!tokenInput.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/broker/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenInput.trim(), label: labelInput.trim() || "Deriv", platform: "DERIV" }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(tr("brokerTestOk"), {
          description: `${data.info?.loginId || ""} · ${data.info?.isVirtual ? tr("brokerVirtual") : tr("brokerReal")}`,
        });
        setAddOpen(false);
        setTokenInput("");
        loadAccounts();
      } else {
        toast.error(data.error || tr("brokerTestFail"));
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/broker/accounts/${id}/test`, { method: "POST" });
      const data = await res.json();
      if (res.ok && data.ok) {
        toast.success(`${tr("brokerTestOk")} — ${data.loginId || ""} · ${data.currency || ""}`);
        loadAccounts();
      } else {
        toast.error(data.error || tr("brokerTestFail"));
        loadAccounts();
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/broker/accounts/${deleteId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(tr("brokerDelete"));
        loadAccounts();
        loadWatchlist();
      } else {
        const data = await res.json();
        toast.error(data.error || tr("brokerTestFail"));
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setDeleteId(null);
    }
  };

  const handleSync = async (id: string) => {
    setSyncingId(id);
    try {
      const res = await fetch(`/api/broker/accounts/${id}/sync`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        toast.success(`${data.created} ${tr("brokerSyncCreated")} · ${data.skipped} ${tr("brokerSyncSkipped")}`);
        loadAccounts();
      } else {
        toast.error(data.error || tr("brokerTestFail"));
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setSyncingId(null);
    }
  };

  const loadInstruments = async () => {
    if (instruments.length > 0) return;
    const account = accounts[0];
    if (!account) {
      toast.error(tr("brokerAddAccount"));
      return;
    }
    setInstrumentsLoading(true);
    try {
      const res = await fetch(`/api/broker/accounts/${account.id}/instruments`);
      const data = await res.json();
      if (res.ok) setInstruments(data.instruments || []);
    } catch {
      toast.error(tr("brokerTestFail"));
    } finally {
      setInstrumentsLoading(false);
    }
  };

  const addFavorite = async (symbol: string, displayName?: string, source?: string) => {
    try {
      const res = await fetch("/api/broker/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, displayName, source: source || "DERIV" }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`${displayName || symbol} ★`);
        loadWatchlist();
      } else {
        toast.error(data.error || tr("brokerTestFail"));
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    }
  };

  const removeFavorite = async (symbol: string) => {
    try {
      const res = await fetch(`/api/broker/watchlist?symbol=${encodeURIComponent(symbol)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        loadWatchlist();
      } else {
        toast.error(tr("brokerTestFail"));
      }
    } catch {
      toast.error(tr("brokerTestFail"));
    }
  };

  const handleAddTradingview = async () => {
    const sym = tvSymbol.trim().toUpperCase();
    if (!sym) return;
    await addFavorite(sym, sym, "TRADINGVIEW");
    setTvSymbol("");
  };

  // ─── Derived ─────────────────────────────────────────────────────
  const filteredInstruments = useMemo(() => {
    if (!search.trim()) return [];
    const q = search.trim().toLowerCase();
    return instruments
      .filter(
        (i) =>
          i.symbol.toLowerCase().includes(q) ||
          i.displayName.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [instruments, search]);

  const favoriteSymbols = useMemo(
    () => new Set(favorites.map((f) => f.symbol)),
    [favorites]
  );

  // ─── Render ──────────────────────────────────────────────────────
  return (
    <div className="p-4 md:p-6 space-y-6 max-w-5xl mx-auto">
      {/* En-tête */}
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-lg bg-primary/10">
          <Landmark className="h-6 w-6 text-primary" />
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-bold">{tr("brokerTab")}</h1>
          <p className="text-sm text-muted-foreground">{tr("brokerAccountsDesc")}</p>
        </div>
      </div>

      {/* Comptes */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="h-4 w-4" />
              {tr("brokerAccountsTitle")}
            </CardTitle>
            <CardDescription className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
              {tr("brokerAccountsDesc2")}
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4 mr-1.5" />
            {tr("brokerAddAccount")}
          </Button>
        </CardHeader>
        <CardContent>
          {accountsLoading ? (
            <p className="text-sm text-muted-foreground py-4">{tr("brokerLoading")}</p>
          ) : accounts.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <CircleDot className="h-8 w-8 mx-auto text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">{tr("brokerAddAccount")} →</p>
            </div>
          ) : (
            <div className="space-y-3">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4 p-3 rounded-lg border bg-card"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{acc.label}</span>
                      <Badge variant="outline" className="text-[10px] font-mono">DERIV</Badge>
                      {acc.isVirtual && (
                        <Badge variant="outline" className="text-[10px] bg-sky-600/10 text-sky-700 dark:text-sky-400 border-sky-600/30">
                          {tr("brokerVirtualBadge")}
                        </Badge>
                      )}
                      {acc.status === "active" ? (
                        <Badge className="bg-green-600/15 text-green-700 dark:text-green-400 border-green-600/30 text-[10px]">
                          {tr("brokerStatusActive")}
                        </Badge>
                      ) : acc.status === "error" ? (
                        <Badge className="bg-red-600/15 text-red-700 dark:text-red-400 border-red-600/30 text-[10px]">
                          {tr("brokerStatusError")}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px]">
                          {tr("brokerStatusDisabled")}
                        </Badge>
                      )}
                      {/* Permission du token : Commerce = trading DTrader */}
                      {(() => {
                        const scopes = (acc.scopes || "").split(",").map((s) => s.trim());
                        const canTrade = scopes.includes("trade") || scopes.includes("admin");
                        return (
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px]",
                              canTrade
                                ? "bg-amber-600/10 text-amber-700 dark:text-amber-400 border-amber-600/30"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {canTrade
                              ? tr("brokerScopeTrade")
                              : scopes.includes("read")
                                ? tr("brokerScopeRead")
                                : tr("brokerScopeNone")}
                          </Badge>
                        );
                      })()}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-0.5 items-center">
                      <span className="flex items-center gap-1.5">
                        {tr("brokerBalance")}:{" "}
                        <span className="font-medium text-foreground font-mono tabular-nums">
                          {liveBalances[acc.id]
                            ? liveBalances[acc.id].balance.toFixed(2)
                            : acc.balance != null
                              ? acc.balance.toFixed(2)
                              : "—"}{" "}
                          {liveBalances[acc.id]?.currency || acc.currency || ""}
                        </span>
                        {liveBalances[acc.id] && (
                          <span className="inline-flex items-center gap-1 text-[9px] uppercase tracking-wide text-green-600 dark:text-green-400">
                            <span className="relative flex h-1.5 w-1.5">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-75" />
                              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green-500" />
                            </span>
                            {tr("brokerLiveDot")}
                          </span>
                        )}
                      </span>
                      {acc._count && (
                        <span>
                          {acc._count.trades} {tr("brokerTradesImported")}
                        </span>
                      )}
                      {acc.lastSyncAt && (
                        <span>
                          {tr("brokerLastSync")}: {new Date(acc.lastSyncAt).toLocaleString(language === "fr" ? "fr-FR" : "en-GB")}
                        </span>
                      )}
                    </div>
                    {acc.status === "error" && acc.lastError && (
                      <p className="text-xs text-red-600 mt-1 flex items-start gap-1">
                        <ShieldAlert className="h-3 w-3 mt-0.5 shrink-0" />
                        <span className="line-clamp-2">{acc.lastError}</span>
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleTest(acc.id)}
                      disabled={testingId === acc.id}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 mr-1 ${testingId === acc.id ? "animate-spin" : ""}`} />
                      {tr("brokerTestConnection")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSync(acc.id)}
                      disabled={syncingId === acc.id || acc.status !== "active"}
                      title={tr("brokerSyncTitle")}
                    >
                      <Download className={`h-3.5 w-3.5 mr-1 ${syncingId === acc.id ? "animate-spin" : ""}`} />
                      {tr("brokerSyncButton")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 hover:text-red-700"
                      onClick={() => setDeleteId(acc.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Watchlist & favoris */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CandlestickChart className="h-4 w-4" />
            {tr("brokerWatchlistTitle")}
          </CardTitle>
          <CardDescription>{tr("brokerWatchlistDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Favoris actuels */}
          <div>
            <p className="text-sm font-medium mb-2">{tr("brokerFavorites")}</p>
            {favorites.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tr("brokerNoFavorites")}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {favorites.map((f) => (
                  <span
                    key={f.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-primary/5 text-sm"
                  >
                    <button
                      onClick={() => removeFavorite(f.symbol)}
                      className="text-yellow-500 hover:text-red-500 transition-colors"
                      title={tr("brokerDelete")}
                    >
                      <Star className="h-3.5 w-3.5 fill-current" />
                    </button>
                    <span className="font-medium">{f.displayName}</span>
                    {f.source !== "DERIV" && (
                      <Badge variant="outline" className="text-[9px] px-1 py-0">TV</Badge>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          <Separator />

          {/* Symbole TradingView manuel */}
          <div className="space-y-2">
            <Label className="text-sm">{tr("brokerAddTradingview")}</Label>
            <div className="flex gap-2">
              <Input
                value={tvSymbol}
                onChange={(e) => setTvSymbol(e.target.value)}
                placeholder="NAS100, US30, SPX500…"
                className="max-w-xs"
              />
              <Button variant="outline" onClick={handleAddTradingview}>
                {tr("brokerAdd")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{tr("brokerTradingviewHint")}</p>
          </div>

          <Separator />

          {/* Recherche d'instruments Deriv */}
          <div className="space-y-2">
            <Label className="text-sm">{tr("brokerInstruments")}</Label>
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  loadInstruments();
                }}
                onFocus={loadInstruments}
                placeholder={tr("brokerWatchlistSearch")}
                className="pl-9"
              />
            </div>
            {instrumentsLoading && (
              <p className="text-xs text-muted-foreground">{tr("brokerLoading")}</p>
            )}
            {filteredInstruments.length > 0 && (
              <ScrollArea className="h-64 rounded-md border">
                <div className="p-2 space-y-1">
                  {filteredInstruments.map((inst) => (
                    <div
                      key={inst.symbol}
                      className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 text-sm"
                    >
                      <span className="flex-1 font-medium truncate">{inst.displayName}</span>
                      <Badge variant="outline" className="text-[9px] hidden md:inline">
                        {MARKET_LABEL[inst.market] ? tr(MARKET_LABEL[inst.market]) : inst.market}
                      </Badge>
                      <span
                        className={`text-[10px] w-12 text-center ${
                          inst.isOpen ? "text-green-600" : "text-muted-foreground"
                        }`}
                      >
                        {inst.isOpen ? tr("brokerMarketOpen") : tr("brokerMarketClosed")}
                      </span>
                      <button
                        onClick={() =>
                          favoriteSymbols.has(inst.symbol)
                            ? removeFavorite(inst.symbol)
                            : addFavorite(inst.symbol, inst.displayName, "DERIV")
                        }
                        className={`transition-colors ${
                          favoriteSymbols.has(inst.symbol)
                            ? "text-yellow-500"
                            : "text-muted-foreground/40 hover:text-yellow-500"
                        }`}
                      >
                        <Star className={`h-4 w-4 ${favoriteSymbols.has(inst.symbol) ? "fill-current" : ""}`} />
                      </button>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Analyses */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Circle className="h-4 w-4" />
            {tr("brokerAnalysesTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {analyses.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr("brokerAnalysesEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {analyses.map((a) => (
                <div key={a.id} className="flex items-center gap-3 p-2.5 rounded-lg border text-sm">
                  <span className="font-medium">{a.symbol}</span>
                  {a.title && <span className="text-muted-foreground truncate">{a.title}</span>}
                  {a.timeframe && <Badge variant="outline" className="text-[9px]">{a.timeframe}</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {new Date(a.createdAt).toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog : connexion d'un compte */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("brokerAddAccount")}</DialogTitle>
            <DialogDescription>{tr("brokerPlatformDeriv")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="broker-label">{tr("brokerLabelLabel")}</Label>
              <Input
                id="broker-label"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Deriv"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="broker-token">{tr("brokerTokenLabel")}</Label>
              <Input
                id="broker-token"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={tr("brokerTokenPlaceholder")}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground leading-relaxed">{tr("brokerTokenHelp")}</p>
              <a
                href="https://app.deriv.com/account/api-token"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                {tr("brokerTokenLink")}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              {tr("brokerCancel")}
            </Button>
            <Button onClick={handleAddAccount} disabled={saving || !tokenInput.trim()}>
              {saving ? tr("brokerLoading") : tr("brokerSave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alert : suppression compte */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("brokerDelete")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("brokerDeleteConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("brokerCancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
              {tr("brokerDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
