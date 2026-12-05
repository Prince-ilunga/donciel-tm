"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  Zap,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  Search,
  Landmark,
  ShieldAlert,
  ExternalLink,
  TriangleAlert,
} from "lucide-react";
import type { BrokerAccountLite } from "./positions-panel";

// ═════════════════════════════════════════════════════════════
// Ticket de trading DTrader (Phase 3).
// - Uniquement les comptes Deriv dont le token a la permission
//   « Commerce » (scope "trade" ou "admin").
// - Double confirmation : 1) aperçu du prix, 2) boîte de dialogue
//   avec accusé de risque obligatoire. Le serveur exige confirm:true.
// - Produits DTrader uniquement : multiplicateurs + options Rise/Fall.
//   Aucun CFD MT5 (impossible via l'API Deriv).
// ═════════════════════════════════════════════════════════════

interface TradingTicketProps {
  accounts: BrokerAccountLite[];
  symbol: string | null;
  displayName: string | null;
  quote: number | null;
  tr: (key: string) => string;
  language: "fr" | "en";
  onExecuted: () => void;
}

interface ProposalPreview {
  askPrice: number;
  payout: number;
  spotPrice: number;
  currency: string;
  longcode: string;
}

type TicketMode = "MULT" | "RISEFALL";

const MULTIPLIERS = [100, 200, 300, 400, 500, 1000];
const TICK_DURATIONS = [1, 2, 3, 5, 10];
const MINUTE_DURATIONS = [1, 2, 3, 5, 10, 15, 30, 60];

function accountCanTrade(a: BrokerAccountLite): boolean {
  if (a.status !== "active") return false;
  const scopes = (a.scopes || "").split(",").map((s) => s.trim());
  return scopes.includes("trade") || scopes.includes("admin");
}

function isSynthetic(symbol: string | null): boolean {
  if (!symbol) return false;
  return /^(R_|1HZ|BOOM|CRASH|JD|STEP_IDX)/.test(symbol);
}

export function TradingTicket({ accounts, symbol, displayName, quote, tr, language, onExecuted }: TradingTicketProps) {
  const tradingAccounts = useMemo(() => accounts.filter(accountCanTrade), [accounts]);
  const readonlyAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && !accountCanTrade(a)),
    [accounts]
  );

  // ─── Ticket ───────────────────────────────────────────────
  const [accountId, setAccountId] = useState<string | null>(null);
  const [mode, setMode] = useState<TicketMode>("MULT");
  const [direction, setDirection] = useState<"CALL" | "PUT">("CALL");
  const [stake, setStake] = useState("10");
  const [multiplier, setMultiplier] = useState("100");
  const [duration, setDuration] = useState("5");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [dealCancellation, setDealCancellation] = useState(false);

  // ─── Preview + confirmation ────────────────────────────────
  const [preview, setPreview] = useState<ProposalPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [riskAck, setRiskAck] = useState(false);

  const effectiveAccountId = useMemo(
    () => tradingAccounts.find((a) => a.id === accountId)?.id ?? tradingAccounts[0]?.id ?? null,
    [tradingAccounts, accountId]
  );
  const effectiveAccount = tradingAccounts.find((a) => a.id === effectiveAccountId) ?? null;
  const isSyntheticSymbol = isSynthetic(symbol);
  const durationUnit: "t" | "m" = isSyntheticSymbol ? "t" : "m";
  const durationOptions = durationUnit === "t" ? TICK_DURATIONS : MINUTE_DURATIONS;

  // Durée valide quand le symbole change (ticks vs minutes)
  useEffect(() => {
    const d = Number(duration);
    if (!durationOptions.includes(d)) setDuration(String(durationOptions[2] ?? durationOptions[0]));
  }, [durationUnit]);

  const contractType = mode === "MULT" ? (direction === "CALL" ? "MULTUP" : "MULTDOWN") : direction;
  const stakeNum = Number(stake);
  const ticketValid =
    !!symbol &&
    Number.isFinite(stakeNum) &&
    stakeNum >= 0.35 &&
    (mode === "RISEFALL" ||
      ((stopLoss === "" && takeProfit === "") || (Number(stopLoss) > 0 && Number(takeProfit) > 0)));

  const resetPreview = useCallback(() => setPreview(null), []);

  const handlePreview = async () => {
    if (!effectiveAccountId || !symbol || !ticketValid) {
      toast.error(tr("tradePreviewFirst"));
      return;
    }
    setPreviewing(true);
    try {
      const res = await fetch(`/api/broker/accounts/${effectiveAccountId}/propose`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractType,
          symbol,
          stake: stakeNum,
          multiplier: mode === "MULT" ? Number(multiplier) : undefined,
          duration: mode === "RISEFALL" ? Number(duration) : undefined,
          durationUnit: mode === "RISEFALL" ? durationUnit : undefined,
          stopLoss: mode === "MULT" && stopLoss !== "" ? Number(stopLoss) : undefined,
          takeProfit: mode === "MULT" && takeProfit !== "" ? Number(takeProfit) : undefined,
          dealCancellation: mode === "MULT" ? dealCancellation : false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.proposal) {
        setPreview({
          askPrice: data.proposal.askPrice,
          payout: data.proposal.payout,
          spotPrice: data.proposal.spotPrice,
          currency: data.proposal.currency,
          longcode: data.proposal.longcode,
        });
      } else {
        setPreview(null);
        toast.error(data.error || tr("tradeFailed"));
      }
    } catch {
      toast.error(tr("tradeFailed"));
    } finally {
      setPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!effectiveAccountId || !preview) return;
    setExecuting(true);
    try {
      const res = await fetch(`/api/broker/accounts/${effectiveAccountId}/buy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractType,
          symbol,
          stake: stakeNum,
          multiplier: mode === "MULT" ? Number(multiplier) : undefined,
          duration: mode === "RISEFALL" ? Number(duration) : undefined,
          durationUnit: mode === "RISEFALL" ? durationUnit : undefined,
          stopLoss: mode === "MULT" && stopLoss !== "" ? Number(stopLoss) : undefined,
          takeProfit: mode === "MULT" && takeProfit !== "" ? Number(takeProfit) : undefined,
          dealCancellation: mode === "MULT" ? dealCancellation : false,
          confirm: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.buy) {
        toast.success(tr("tradeSuccess"), {
          description: tr("tradeSuccessDesc").replace("{id}", data.buy.contractId),
        });
        setPreview(null);
        setConfirmOpen(false);
        setRiskAck(false);
        onExecuted();
      } else {
        toast.error(data.error || tr("tradeFailed"));
      }
    } catch {
      toast.error(tr("tradeFailed"));
    } finally {
      setExecuting(false);
    }
  };

  // ─── États vides ──────────────────────────────────────────
  if (accounts.length === 0 || tradingAccounts.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="h-4 w-4" />
            {tr("tradeTitle")}
          </CardTitle>
          <CardDescription>{tr("tradeDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="py-10 text-center space-y-4">
          <Landmark className="h-10 w-10 mx-auto text-muted-foreground/30" />
          <div className="space-y-1.5 max-w-md mx-auto">
            <p className="text-sm font-medium">{tr("tradeNoTradingAccount")}</p>
            <p className="text-xs text-muted-foreground leading-relaxed">{tr("tradeNoTradingAccountHint")}</p>
          </div>
          <a
            href="https://app.deriv.com/account/api-token"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            app.deriv.com/account/api-token
            <ExternalLink className="h-3 w-3" />
          </a>
        </CardContent>
      </Card>
    );
  }

  const potentialProfit = preview ? preview.payout - preview.askPrice : 0;

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <div className="flex-1 min-w-0 space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Zap className="h-4 w-4" />
                {tr("tradeTitle")}
                <Badge className="bg-amber-600/15 text-amber-700 dark:text-amber-400 border border-amber-600/30 text-[10px]">
                  {tr("tradeBadgeActive")}
                </Badge>
              </CardTitle>
              <CardDescription>{tr("tradeDesc")}</CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Select value={effectiveAccountId ?? undefined} onValueChange={(v) => { setAccountId(v); resetPreview(); }}>
                <SelectTrigger className="h-8 w-[170px] text-xs">
                  <SelectValue placeholder={tr("analysisAccountLabel")} />
                </SelectTrigger>
                <SelectContent>
                  {tradingAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.label}{a.isVirtual ? " · Démo" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          {/* Avertissement comptes lecture seule */}
          {readonlyAccounts.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/50 border rounded-md px-3 py-2">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              {tr("tradeScopeWarn")}
            </div>
          )}

          {!symbol ? (
            <p className="text-sm text-muted-foreground py-4 text-center flex items-center justify-center gap-2">
              <Search className="h-4 w-4 opacity-50" />
              {tr("analysisSelectSymbol")}
            </p>
          ) : (
            <>
              {/* Actif courant */}
              <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg border bg-muted/30 text-sm">
                <div className="min-w-0">
                  <span className="font-semibold truncate">{displayName ?? symbol}</span>
                  <span className="ml-2 text-[10px] text-muted-foreground font-mono">{symbol}</span>
                </div>
                {quote != null && (
                  <span className="font-mono tabular-nums text-xs text-muted-foreground shrink-0">
                    spot: {quote.toLocaleString("fr-FR", { maximumFractionDigits: 6 })}
                  </span>
                )}
              </div>

              {/* Type de contrat */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">{tr("tradeContractType")}</Label>
                  <div className="flex rounded-lg border p-0.5 text-xs font-medium">
                    <button
                      onClick={() => { setMode("MULT"); resetPreview(); }}
                      className={cn(
                        "flex-1 px-2 py-1.5 rounded-md transition-colors",
                        mode === "MULT" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tr("tradeTypeMult")}
                    </button>
                    <button
                      onClick={() => { setMode("RISEFALL"); resetPreview(); }}
                      className={cn(
                        "flex-1 px-2 py-1.5 rounded-md transition-colors",
                        mode === "RISEFALL" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tr("tradeTypeRiseFall")}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{tr("tradeDirection")}</Label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => { setDirection("CALL"); resetPreview(); }}
                      className={cn(
                        "flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors",
                        direction === "CALL"
                          ? "bg-green-600/15 text-green-700 dark:text-green-400 border-green-600/40"
                          : "text-muted-foreground hover:bg-muted/60"
                      )}
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      {tr("tradeDirectionUp")}
                    </button>
                    <button
                      onClick={() => { setDirection("PUT"); resetPreview(); }}
                      className={cn(
                        "flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors",
                        direction === "PUT"
                          ? "bg-red-600/15 text-red-700 dark:text-red-400 border-red-600/40"
                          : "text-muted-foreground hover:bg-muted/60"
                      )}
                    >
                      <ArrowDownRight className="h-3.5 w-3.5" />
                      {tr("tradeDirectionDown")}
                    </button>
                  </div>
                </div>
              </div>

              {/* Paramètres */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="trade-stake" className="text-xs">{tr("tradeStake")}</Label>
                  <Input
                    id="trade-stake"
                    type="number"
                    min={0.35}
                    step={0.5}
                    value={stake}
                    onChange={(e) => { setStake(e.target.value); resetPreview(); }}
                    placeholder={tr("tradeStakePlaceholder")}
                    className="h-8"
                  />
                </div>
                {mode === "MULT" ? (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-xs">{tr("tradeMultiplier")}</Label>
                      <Select value={multiplier} onValueChange={(v) => { setMultiplier(v); resetPreview(); }}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MULTIPLIERS.map((m) => (
                            <SelectItem key={m} value={String(m)}>x{m}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="trade-sl" className="text-xs">{tr("tradeStopLoss")}</Label>
                      <Input
                        id="trade-sl"
                        type="number"
                        min={0.01}
                        value={stopLoss}
                        onChange={(e) => { setStopLoss(e.target.value); resetPreview(); }}
                        placeholder="—"
                        className="h-8"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="trade-tp" className="text-xs">{tr("tradeTakeProfit")}</Label>
                      <Input
                        id="trade-tp"
                        type="number"
                        min={0.01}
                        value={takeProfit}
                        onChange={(e) => { setTakeProfit(e.target.value); resetPreview(); }}
                        placeholder="—"
                        className="h-8"
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5 col-span-2 sm:col-span-3">
                    <Label className="text-xs">
                      {tr("tradeDuration")} ({durationUnit === "t" ? tr("tradeTicks") : tr("tradeMinutes")})
                    </Label>
                    <div className="flex rounded-lg border p-0.5 text-xs font-mono flex-wrap">
                      {durationOptions.map((d) => (
                        <button
                          key={d}
                          onClick={() => { setDuration(String(d)); resetPreview(); }}
                          className={cn(
                            "px-2.5 py-1 rounded-md transition-colors",
                            Number(duration) === d
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {(mode === "MULT" && (stopLoss !== "" || takeProfit !== "")) && (
                <p className="text-[11px] text-muted-foreground">{tr("tradeSlTpHint")}</p>
              )}

              {mode === "MULT" && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <Checkbox
                    checked={dealCancellation}
                    onCheckedChange={(v) => { setDealCancellation(v === true); resetPreview(); }}
                    className="h-3.5 w-3.5"
                  />
                  {tr("tradeDealCancellation")}
                </label>
              )}

              {/* Aperçu */}
              <div className="space-y-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={handlePreview}
                  disabled={previewing || !ticketValid}
                >
                  {previewing ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5 mr-1" />
                  )}
                  {previewing ? tr("tradePreviewLoading") : tr("tradePreview")}
                </Button>

                {preview && (
                  <div className="rounded-lg border bg-card p-3 space-y-2">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <p className="text-[10px] text-muted-foreground">{tr("tradeAskPrice")}</p>
                        <p className="text-sm font-semibold font-mono tabular-nums">
                          {preview.askPrice.toFixed(2)} {preview.currency}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">{tr("tradePayout")}</p>
                        <p className="text-sm font-semibold font-mono tabular-nums text-green-600 dark:text-green-400">
                          {preview.payout.toFixed(2)} {preview.currency}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">{tr("tradeSpot")}</p>
                        <p className="text-sm font-semibold font-mono tabular-nums">
                          {preview.spotPrice.toLocaleString("fr-FR", { maximumFractionDigits: 6 })}
                        </p>
                      </div>
                    </div>
                    {preview.longcode && (
                      <p className="text-[10px] text-muted-foreground leading-snug line-clamp-2">{preview.longcode}</p>
                    )}
                    <Button
                      className="w-full h-9 bg-amber-600 hover:bg-amber-700 text-white"
                      onClick={() => setConfirmOpen(true)}
                    >
                      <Zap className="h-3.5 w-3.5 mr-1.5" />
                      {tr("tradePlaceOrder")}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* ─── Double confirmation (étape 2) ─── */}
      <AlertDialog open={confirmOpen} onOpenChange={(open) => { if (!open) { setConfirmOpen(false); setRiskAck(false); } }}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <TriangleAlert className="h-5 w-5 text-amber-500" />
              {tr("tradeConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>{tr("tradeConfirmDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          {preview && (
            <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{tr("analysisAccountLabel")}</span>
                <span className="font-medium">{effectiveAccount?.label}{effectiveAccount?.isVirtual ? " · Démo" : ""}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{tr("tradeContractType")}</span>
                <span className="font-medium">{mode === "MULT" ? tr("tradeTypeMult") : tr("tradeTypeRiseFall")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{tr("tradeDirection")}</span>
                <span className={cn("font-semibold", direction === "CALL" ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400")}>
                  {direction === "CALL" ? tr("tradeDirectionUp") : tr("tradeDirectionDown")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{displayName ?? symbol}</span>
                <span className="font-mono">{symbol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{tr("tradeStake")}</span>
                <span className="font-medium font-mono">{stakeNum.toFixed(2)} {preview.currency}</span>
              </div>
              {mode === "MULT" && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tr("tradeMultiplier")}</span>
                  <span className="font-medium font-mono">x{multiplier}</span>
                </div>
              )}
              {mode === "MULT" && stopLoss !== "" && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tr("tradeStopLoss")} / {tr("tradeTakeProfit")}</span>
                  <span className="font-medium font-mono">{Number(stopLoss).toFixed(2)} / {Number(takeProfit).toFixed(2)}</span>
                </div>
              )}
              {mode === "RISEFALL" && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tr("tradeDuration")}</span>
                  <span className="font-medium font-mono">{duration} {durationUnit === "t" ? tr("tradeTicks") : tr("tradeMinutes")}</span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1.5">
                <span className="text-muted-foreground">{tr("tradeAskPrice")}</span>
                <span className="font-semibold font-mono">{preview.askPrice.toFixed(2)} {preview.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{tr("tradePotentialProfit")}</span>
                <span className="font-semibold font-mono text-green-600 dark:text-green-400">
                  +{potentialProfit.toFixed(2)} {preview.currency}
                </span>
              </div>
            </div>
          )}
          <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer leading-relaxed">
            <Checkbox
              checked={riskAck}
              onCheckedChange={(v) => setRiskAck(v === true)}
              className="mt-0.5"
            />
            {tr("tradeRiskAck")}
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setConfirmOpen(false); setRiskAck(false); }}>
              {tr("tradeCancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleExecute();
              }}
              disabled={!riskAck || executing || !preview}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {executing ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <Zap className="h-4 w-4 mr-1.5" />
              )}
              {tr("tradeExecute")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
