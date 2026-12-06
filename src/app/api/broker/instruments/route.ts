import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DerivClient } from '@/lib/broker/deriv';
import { TRADINGVIEW_INSTRUMENTS } from '@/lib/broker/symbols';
import { PUBLIC_INSTRUMENTS } from '@/lib/market/publicData';
import type { BrokerInstrument } from '@/lib/broker/types';

// ─── GET : liste des actifs (public Deriv + fallbacks TradingView) ───
// Aucune connexion de compte requise : active_symbols est un appel public.
// Cache mémoire 5 minutes pour limiter les appels vers l'API Deriv.

interface InstrumentsCache {
  data: BrokerInstrument[];
  fetchedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const g = globalThis as unknown as { __brokerInstrumentsCache?: InstrumentsCache };

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const cached = g.__brokerInstrumentsCache;
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return NextResponse.json({ instruments: cached.data, cached: true });
    }

    // Les actifs TradingView restent disponibles même si l'API Deriv
    // est injoignable (dégradation gracieuse).
    let derivInstruments: BrokerInstrument[] = [];
    let degraded = false;
    try {
      const client = new DerivClient(null);
      try {
        derivInstruments = await client.getInstruments();
      } finally {
        client.close();
      }
    } catch (e) {
      degraded = true;
      console.error(
        'Instruments Deriv indisponibles, fallback TradingView:',
        e instanceof Error ? e.message : e
      );
    }

    // Complète avec les actifs TradingView (indices US/EU, pétrole…)
    const seen = new Set(derivInstruments.map((i) => i.symbol));
    const tvInstruments: BrokerInstrument[] = TRADINGVIEW_INSTRUMENTS.filter(
      (tv) => !seen.has(tv.symbol)
    ).map((tv) => ({
      symbol: tv.symbol,
      displayName: tv.displayName,
      market: 'tradingview',
      marketName: 'TradingView',
      isOpen: true,
      source: 'TRADINGVIEW' as const,
    }));

    const instruments = [...derivInstruments, ...tvInstruments];
    // Dégradé (Deriv injoignable) : les actifs publics de la charte
    // (forex, or/argent, crypto — codes Deriv) restent sélectionnables,
    // la source « Marchés publics » les sert sans Deriv.
    if (degraded) {
      const publicInstruments: BrokerInstrument[] = PUBLIC_INSTRUMENTS.filter(
        (p) => !instruments.some((i) => i.symbol === p.symbol)
      ).map((p) => ({
        symbol: p.symbol,
        displayName: p.displayName,
        market: 'tradingview',
        marketName: 'Marchés publics',
        isOpen: true,
        source: 'TRADINGVIEW' as const,
      }));
      instruments.push(...publicInstruments);
    }
    if (!degraded) {
      g.__brokerInstrumentsCache = { data: instruments, fetchedAt: Date.now() };
    }

    return NextResponse.json({ instruments, cached: false, degraded });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Broker public instruments error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
