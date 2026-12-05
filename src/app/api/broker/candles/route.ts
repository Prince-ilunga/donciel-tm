import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DerivClient } from '@/lib/broker/deriv';
import { DERIV_GRANULARITIES } from '@/lib/broker/symbols';

// ─── GET : bougies OHLC publiques (ticks_history Deriv, sans compte) ───
// Query: ?symbol=frxXAUUSD&granularity=3600&count=300[&end=<epoch>]
// `end` (epoch secondes) : pagination cursor-based de l'historique —
// utilisé par DONCIEL CHART PRO pour le chargement progressif. Absent → latest.
// Les données de marché Deriv sont publiques : aucune connexion de compte
// n'est requise. Aucun ordre n'est possible.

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

    const client = new DerivClient(null);
    try {
      const candles = await client.getCandles(symbol, granularity, count, end);
      return NextResponse.json({ symbol, granularity, end: end ?? 'latest', candles });
    } finally {
      client.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Broker public candles error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
