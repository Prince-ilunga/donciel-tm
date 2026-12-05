"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppStore } from "@/stores/app-store";
import { toast } from "sonner";
import { Eye, Landmark, RefreshCw, ShieldCheck } from "lucide-react";
import type { BrokerPosition } from "@/lib/broker/types";
import { formatQuote, type LiveQuote } from "./shared";

// ═════════════════════════════════════════════════════════════
// Positions en cours (Lecture seule) — portfolio Deriv enrichi.
// Aucune action d'ordre : ouverture/clôture impossibles ici.
// ═════════════════════════════════════════════════════════════

export interface BrokerAccountLite {
  id: string;
  label: string;
  status: string;
  currency: string | null;
  balance: number | null;
}

interface PositionsPanelProps {
  accounts: BrokerAccountLite[];
  tr: (key: string) => string;
  language: "fr" | "en";
}

export function PositionsPanel({ accounts, tr, language }: PositionsPanelProps) {
  const { setActiveTab } = useAppStore();
  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === "active"), [accounts]);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [positions, setPositions] = useState<BrokerPosition[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Compte effectif : dérivé, pas d'effet nécessaire
  const effectiveAccountId = useMemo(
    () => activeAccounts.find((a) => a.id === accountId)?.id ?? activeAccounts[0]?.id ?? null,
    [activeAccounts, accountId]
  );

  // Polling des positions (15 s) + rafraîchissement manuel
  useEffect(() => {
    if (!effectiveAccountId) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/broker/accounts/${effectiveAccountId}/positions`);
        const data = await res.json();
        if (!cancelled && res.ok) setPositions(data.positions || []);
      } catch {
        /* silencieux : le prochain cycle réessaiera */
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    const timer = setInterval(run, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [effectiveAccountId, refreshKey]);

  if (activeAccounts.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Eye className="h-4 w-4" />
            {tr("analysisPositions")}
          </CardTitle>
          <CardDescription>{tr("analysisPositionsDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="py-10 text-center space-y-4">
          <Landmark className="h-10 w-10 mx-auto text-muted-foreground/30" />
          <div className="space-y-1 max-w-sm mx-auto">
            <p className="text-sm font-medium">{tr("analysisConnectAccount")}</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {tr("analysisConnectAccountHint")}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setActiveTab("broker")}>
            <Landmark className="h-3.5 w-3.5 mr-1.5" />
            {tr("brokerTab")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const totalProfit = positions.reduce((acc, p) => acc + (p.profit ?? 0), 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <div className="flex-1 min-w-0 space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Eye className="h-4 w-4" />
              {tr("analysisPositions")}
              {positions.length > 0 && (
                <Badge variant="secondary" className="text-[10px]">{positions.length}</Badge>
              )}
            </CardTitle>
            <CardDescription className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-green-600 shrink-0" />
              {tr("analysisPositionsDesc")}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Select value={effectiveAccountId ?? undefined} onValueChange={setAccountId}>
              <SelectTrigger className="h-8 w-[150px] text-xs">
                <SelectValue placeholder={tr("analysisAccountLabel")} />
              </SelectTrigger>
              <SelectContent>
                {activeAccounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => setRefreshKey((k) => k + 1)}
              title={tr("analysisRefresh")}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {loading && positions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            {tr("analysisPositionsLoading")}
          </p>
        ) : positions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            {tr("analysisNoPosition")}
          </p>
        ) : (
          <ScrollArea className="max-h-72">
            <div className="space-y-2 pr-2">
              {positions.map((p) => (
                <div
                  key={p.positionId}
                  className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-lg border bg-card text-sm"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{p.displayName}</span>
                      <Badge
                        className={`text-[10px] border ${
                          p.direction === "LONG"
                            ? "bg-green-600/15 text-green-700 dark:text-green-400 border-green-600/30"
                            : "bg-red-600/15 text-red-700 dark:text-red-400 border-red-600/30"
                        }`}
                      >
                        {p.direction === "LONG" ? "▲" : "▼"} {p.direction}
                      </Badge>
                      {p.currency && (
                        <span className="text-[10px] text-muted-foreground font-mono">{p.currency}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>
                        {tr("analysisPositionStake")}:{" "}
                        <span className="font-medium text-foreground">
                          {p.stake?.toFixed(2)} {p.currency}
                        </span>
                      </span>
                      {p.entrySpot != null && (
                        <span className="font-mono">
                          in: {formatQuote({ quote: p.entrySpot, epoch: 0 } as LiveQuote)}
                        </span>
                      )}
                      {p.currentSpot != null && (
                        <span className="font-mono">
                          spot: {formatQuote({ quote: p.currentSpot, epoch: 0 } as LiveQuote)}
                        </span>
                      )}
                      <span>
                        {tr("analysisPositionOpened")}{" "}
                        {new Date(p.openTime * 1000).toLocaleString(
                          language === "fr" ? "fr-FR" : "en-GB",
                          { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono tabular-nums font-semibold ${
                        (p.profit ?? 0) >= 0
                          ? "text-green-600 dark:text-green-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {(p.profit ?? 0) >= 0 ? "+" : ""}
                      {(p.profit ?? 0).toFixed(2)} {p.currency}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{tr("analysisPositionProfit")}</p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
        {positions.length > 0 && (
          <p className="text-xs text-muted-foreground mt-3 text-right">
            Σ {tr("analysisPositionProfit")}:{" "}
            <span
              className={`font-mono font-semibold ${
                totalProfit >= 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"
              }`}
            >
              {totalProfit >= 0 ? "+" : ""}
              {totalProfit.toFixed(2)}
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
