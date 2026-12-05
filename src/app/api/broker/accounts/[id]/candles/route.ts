import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { DerivClient } from '@/lib/broker/deriv';
import { DERIV_GRANULARITIES } from '@/lib/broker/symbols';

// ─── GET : bougies OHLC (ticks_history Deriv, public) ───
// Query: ?symbol=frxXAUUSD&granularity=3600&count=300
// Données utilisées pour la charte d'ANALYSE (aucun ordre n'est possible).

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const { id } = await params;
    const account = await db.brokerAccount.findFirst({ where: { id, userId: result.user.id } });
    if (!account) {
      return NextResponse.json({ error: 'Compte broker non trouvé' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol');
    const granularity = Number(searchParams.get('granularity') || 3600);
    const count = Number(searchParams.get('count') || 300);

    if (!symbol) {
      return NextResponse.json({ error: 'Paramètre symbol requis' }, { status: 400 });
    }
    if (!DERIV_GRANULARITIES.includes(granularity)) {
      return NextResponse.json(
        { error: `Granularité invalide. Valeurs acceptées : ${DERIV_GRANULARITIES.join(', ')}` },
        { status: 400 }
      );
    }

    // ticks_history est un appel public pour les marchés standards.
    const client = new DerivClient(null);
    try {
      const candles = await client.getCandles(symbol, granularity, count);
      return NextResponse.json({ symbol, granularity, candles });
    } finally {
      client.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Broker candles error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
