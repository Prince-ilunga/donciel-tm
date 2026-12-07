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
  weltrade_synth: { fr: "Indices Synthétiques Weltrade", en: "Weltrade Synthetic Indices" },
  tradingview: { fr: "Indices & Matières Premières", en: "Indices & Commodities" },
};

/** Liste de secours : catalogue Deriv complet (noms officiels) — utilisé
 * si /api/broker/instruments est indisponible ou dégradé, et fusionné
 * avec la réponse API pour compléter les actifs manquants. */
const STATIC_DERIV_ASSETS: AssetOption[] = [
  // Forex — majeures et croisées
  ...["AUD/USD", "EUR/USD", "GBP/USD", "NZD/USD", "USD/CAD", "USD/CHF", "USD/JPY",
    "AUD/CAD", "AUD/CHF", "AUD/JPY", "AUD/NZD", "CAD/CHF", "CAD/JPY", "CHF/JPY",
    "EUR/AUD", "EUR/CAD", "EUR/CHF", "EUR/GBP", "EUR/JPY", "EUR/NZD",
    "GBP/AUD", "GBP/CAD", "GBP/CHF", "GBP/JPY", "GBP/NZD",
    "NZD/CAD", "NZD/CHF", "NZD/JPY",
    // Exotiques
    "USD/ARS", "USD/BRL", "USD/CLP", "USD/CNH", "USD/DZD", "USD/IDR", "USD/INR",
    "USD/KES", "USD/LBP", "USD/MXN", "USD/MYR", "USD/NGN", "USD/PKR", "USD/PHP",
    "USD/RUB", "USD/SGD", "USD/THB", "USD/TRY", "USD/VND", "USD/ZAR",
  ].map((v) => ({ value: v, symbol: v, market: "forex" })),
  // Métaux
  ...["XAU/USD", "XAG/USD", "XPT/USD", "XPD/USD"].map((v) => ({ value: v, symbol: v, market: "forex" })),
  // Cryptomonnaies
  ...["BTC/USD", "ETH/USD", "XRP/USD", "LTC/USD", "SOL/USD", "ADA/USD", "BNB/USD",
    "DOGE/USD", "DOT/USD", "LINK/USD", "AVAX/USD", "TRX/USD", "MATIC/USD",
    "BCH/USD", "XLM/USD", "EOS/USD", "SHIB/USD",
  ].map((v) => ({ value: v, symbol: v, market: "cryptocurrency" })),
  // Indices synthétiques Deriv — volatilité continue et (1s)
  ...["Volatility 10 Index", "Volatility 25 Index", "Volatility 50 Index",
    "Volatility 75 Index", "Volatility 100 Index",
    "Volatility 10 (1s) Index", "Volatility 25 (1s) Index", "Volatility 50 (1s) Index",
    "Volatility 75 (1s) Index", "Volatility 100 (1s) Index",
    // Boom / Crash
    "Boom 300 Index", "Boom 500 Index", "Boom 1000 Index",
    "Boom 300 (1s) Index", "Boom 500 (1s) Index", "Boom 600 (1s) Index", "Boom 900 (1s) Index",
    "Crash 300 Index", "Crash 500 Index", "Crash 1000 Index",
    "Crash 300 (1s) Index", "Crash 500 (1s) Index", "Crash 600 (1s) Index", "Crash 900 (1s) Index",
    // Step, Jump, Range Break
    "Step Index",
    "Jump 10 Index", "Jump 25 Index", "Jump 50 Index", "Jump 75 Index", "Jump 100 Index",
    "Range Break 100 Index", "Range Break 200 Index",
  ].map((v) => ({ value: v, symbol: v, market: "synthetic_index" })),
  // Indices synthétiques Weltrade (SyntX) — FX/SFX Vol d'après la table
  // officielle weltrade.com/trading/tools (SyntX) ; variantes PainX/GainX
  // (400-1200), SwitchX (600-1800), FlipX (1-5) d'après l'article support
  // Weltrade « Types of Synthetic indices » et les pages officielles.
  ...["FX Vol 20", "FX Vol 40", "FX Vol 60", "FX Vol 80", "FX Vol 99",
    "SFX Vol 20", "SFX Vol 40", "SFX Vol 60", "SFX Vol 80", "SFX Vol 99",
    "PainX 400", "PainX 600", "PainX 800", "PainX 999", "PainX 1200",
    "GainX 400", "GainX 600", "GainX 800", "GainX 999", "GainX 1200",
    "SwitchX 600", "SwitchX 1200", "SwitchX 1800",
    "FlipX 1", "FlipX 2", "FlipX 3", "FlipX 4", "FlipX 5",
    "PlusX 1", "FiboX", "QuadX", "TrendX", "BreakX", "MAX PainX", "MAX GainX",
  ].map((v) => ({ value: v, symbol: v, market: "weltrade_synth" })),
  // Indices bourse & matières premières (TradingView)
  ...["NAS100", "US30", "SPX500", "DE40", "UK100", "JPN225", "USOIL"]
    .map((v) => ({ value: v, symbol: v, market: "tradingview" })),
  // Anciennes désignations déjà présentes dans des trades existants
  ...["XAUUSD", "VOLATILITÉ 75 1S", "VOLATILITE 50 1S"]
    .map((v) => ({ value: v, symbol: v, market: "synthetic_index" })),
];

/** Normalisation pour la recherche : casse et accents ignorés. */
const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Ordre d'affichage des groupes. */
const GROUP_ORDER = ["forex", "cryptocurrency", "synthetic_index", "weltrade_synth", "tradingview", "other"];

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
  const [assets, setAssets] = useState<AssetOption[]>(STATIC_DERIV_ASSETS);

  useEffect(() => {
    let alive = true;
    fetch("/api/broker/instruments")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { instruments?: Array<{ symbol: string; displayName: string; market: string }> }) => {
        if (!alive || !Array.isArray(d.instruments) || d.instruments.length === 0) return;
        const live: AssetOption[] = d.instruments
          .filter((i) => i.displayName)
          .map((i) => ({
            value: i.displayName,
            symbol: i.symbol,
            market: MARKET_LABELS[i.market] ? i.market : "other",
          }));
        // Fusion : actifs live d'abord, catalogue statique complète
        // les manquants (déduplication insensible casse/accents).
        const seen = new Set(live.map((a) => norm(a.value)));
        setAssets([...live, ...STATIC_DERIV_ASSETS.filter((a) => !seen.has(norm(a.value)))]);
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
