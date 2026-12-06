import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DERIV_GRANULARITIES } from '@/lib/broker/symbols';
import { fetchPublicCandles, isCoveredInstrument } from '@/lib/market/publicData';

// ─── GET : bougies OHLC réelles « Marchés publics » ───
// Source de marché de DONCIEL CHART PRO en remplacement du flux Deriv
// (bloqué côté datacenter : 520 Cloudflare) et de Yahoo Finance seul
// (429 systématique depuis les IP datacenter). Fournisseurs, dans
// l'ordre : Binance (miroir public, crypto + or PAXG + EURUSD/GBPUSD/
// AUDUSD) → Twelve Data si TWELVE_DATA_API_KEY → Yahoo (durci).
// Query: ?symbol=frxXAUUSD&granularity=3600&count=300[&end=<epoch>]
// `end` (epoch secondes) : pagination rétrograde du chargement progressif.
// Les actifs Deriv synthétiques (R_*, BOOM…) ne sont pas couverts : ils
// n'existent que chez Deriv → onglet « Deriv Officiel ».

export async function GET(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol');
    const granularity = Number(searchParams.get('granularity') || 3600);
    const count = Number(searchParams.get('count') || 300);
    const endRaw = searchParams.get('end');
    const end = endRaw ? Number(endRaw) : undefined;

    if (!symbol) {
      return NextResponse.json({ error: 'Paramètre symbol requis' }, { status: 400 });
    }
    if (!DERIV_GRANULARITIES.includes(granularity)) {
      return NextResponse.json(
        { error: `Granularité invalide. Valeurs acceptées : ${DERIV_GRANULARITIES.join(', ')}` },
        { status: 400 }
      );
    }
    if (end !== undefined && (!Number.isFinite(end) || end <= 0)) {
      return NextResponse.json({ error: 'Paramètre end invalide (epoch secondes attendu)' }, { status: 400 });
    }

    if (!isCoveredInstrument(symbol)) {
      return NextResponse.json(
        {
          error:
            'Actif non couvert par la source Marchés publics (crypto, or via PAXG et EURUSD/GBPUSD/AUDUSD passent par Binance ; les indices passent par Yahoo ; les actifs synthétiques Deriv — Volatility, Boom/Crash… — restent accessibles via l\u2019onglet Deriv Officiel).',
        },
        { status: 400 }
      );
    }

    const candles = await fetchPublicCandles(symbol, granularity, count, end);
    return NextResponse.json({ symbol, granularity, end: end ?? 'latest', source: 'public', candles });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Market public candles error:', message);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
