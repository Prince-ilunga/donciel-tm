"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

// ─── Sélecteur d'actif avec barre de recherche ───
// Catalogue complet : tous les actifs Deriv (forex, métaux, crypto,
// indices synthétiques) servis par /api/broker/instruments (appel
// public, cache 5 min), complétés des indices/matières TradingView.
// Si l'API est indisponible, une liste de secours intégrée couvre les
// actifs essentiels. La recherche ignore casse et accents.

interface AssetOption {
  /** Valeur stockée dans le journal (nom lisible). */
  value: string;
  /** Code technique (frxXAUUSD, R_75…), affiché en second. */
  symbol: string;
  /** Clé de groupe : forex, cryptocurrency, synthetic_index, tradingview… */
  market: string;
}

const MARKET_LABELS: Record<string, { fr: string; en: string }> = {
  forex: { fr: "Forex & Métaux", en: "Forex & Metals" },
  cryptocurrency: { fr: "Cryptomonnaies", en: "Cryptocurrencies" },
  synthetic_index: { fr: "Indices Synthétiques Deriv", en: "Deriv Synthetic Indices" },
  tradingview: { fr: "Indices & Matières Premières", en: "Indices & Commodities" },
};

/** Liste de secours si /api/broker/instruments est indisponible. */
const FALLBACK_ASSETS: AssetOption[] = [
  ...["XAUUSD", "XAGUSD", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "NZD/USD", "USD/CHF", "USD/CAD", "EUR/JPY", "GBP/JPY"]
    .map((v) => ({ value: v, symbol: v, market: "forex" })),
  ...["BTC/USD", "ETH/USD"].map((v) => ({ value: v, symbol: v, market: "cryptocurrency" })),
  ...[
    "VOLATILITÉ 10 1S", "VOLATILITÉ 25 1S", "VOLATILITE 50 1S", "VOLATILITÉ 75 1S", "VOLATILITÉ 100 1S",
    "BOOM 300", "BOOM 500", "BOOM 1000", "CRASH 300", "CRASH 500", "CRASH 1000",
    "STEP INDEX", "JUMP 25", "JUMP 50", "JUMP 75", "JUMP 100", "RANGE BREAK 200",
  ].map((v) => ({ value: v, symbol: v, market: "synthetic_index" })),
  ...["NAS100", "US30", "SPX500", "DE40", "UK100", "JPN225", "USOIL"]
    .map((v) => ({ value: v, symbol: v, market: "tradingview" })),
];

/** Normalisation pour la recherche : casse et accents ignorés. */
const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Ordre d'affichage des groupes. */
const GROUP_ORDER = ["forex", "cryptocurrency", "synthetic_index", "tradingview", "other"];

export function AssetSelect({
  value,
  onChange,
  language,
}: {
  value: string;
  onChange: (v: string) => void;
  language: "fr" | "en";
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [assets, setAssets] = useState<AssetOption[]>(FALLBACK_ASSETS);

  useEffect(() => {
    let alive = true;
    fetch("/api/broker/instruments")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { instruments?: Array<{ symbol: string; displayName: string; market: string }> }) => {
        if (!alive || !Array.isArray(d.instruments) || d.instruments.length === 0) return;
        const list: AssetOption[] = d.instruments
          .filter((i) => i.displayName)
          .map((i) => ({
            value: i.displayName,
            symbol: i.symbol,
            market: MARKET_LABELS[i.market] ? i.market : "other",
          }));
        setAssets(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Filtre maison : insensible à la casse et aux accents, sur le nom
  // et le code. shouldFilter={false} désactive le filtre cmdk.
  const filtered = useMemo(() => {
    const q = norm(query);
    if (!q) return assets;
    return assets.filter(
      (a) => norm(a.value).includes(q) || norm(a.symbol).includes(q)
    );
  }, [assets, query]);

  const groups = useMemo(() => {
    const byMarket = new Map<string, AssetOption[]>();
    for (const a of filtered) {
      const arr = byMarket.get(a.market) ?? [];
      arr.push(a);
      byMarket.set(a.market, arr);
    }
    return GROUP_ORDER.filter((m) => byMarket.has(m)).map((m) => ({
      market: m,
      label: MARKET_LABELS[m]?.[language] ?? m,
      items: byMarket.get(m)!,
    }));
  }, [filtered, language]);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full h-9 justify-between font-normal"
        >
          <span className={cn("font-mono truncate", !value && "text-muted-foreground")}>
            {value || (language === "fr" ? "Rechercher un actif…" : "Search an asset…")}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={language === "fr" ? "Rechercher un actif…" : "Search an asset…"}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-72 overflow-y-auto">
            <CommandEmpty>
              {language === "fr" ? "Aucun actif trouvé." : "No asset found."}
            </CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={g.market} heading={g.label}>
                {g.items.map((a) => (
                  <CommandItem
                    key={a.symbol}
                    value={a.symbol}
                    onSelect={() => {
                      onChange(a.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    className="gap-2"
                  >
                    <Check className={cn("h-4 w-4 shrink-0", value === a.value ? "opacity-100" : "opacity-0")} />
                    <span className="font-mono text-sm truncate flex-1">{a.value}</span>
                    {a.symbol !== a.value && (
                      <span className="text-[10px] text-muted-foreground truncate max-w-[90px]">{a.symbol}</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
