import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DERIV_GRANULARITIES } from '@/lib/broker/symbols';
import { fetchYahooCandles, yahooSymbolFor } from '@/lib/market/yahoo';

// ─── GET : bougies OHLC réelles « Marchés publics » (Yahoo Finance) ───
// Source de marché de DONCIEL CHART PRO en remplacement du flux Deriv
// (bloqué côté datacenter : 520 Cloudflare). Endpoint public Yahoo,
// sans clé ni compte : forex, or/argent, crypto, indices, pétrole.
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

    const ySymbol = yahooSymbolFor(symbol);
    if (!ySymbol) {
      return NextResponse.json(
        {
          error:
            'Actif non couvert par la source Marchés publics (forex, or/argent, crypto et indices sont disponibles ; les actifs synthétiques Deriv — Volatility, Boom/Crash… — restent accessibles via l\u2019onglet Deriv Officiel).',
        },
        { status: 400 }
      );
    }

    const candles = await fetchYahooCandles(ySymbol, granularity, count, end);
    return NextResponse.json({ symbol, granularity, end: end ?? 'latest', source: 'yahoo', candles });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Market public candles error:', message);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
