import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { DerivClient } from '@/lib/broker/deriv';

// ─── GET : instruments Deriv disponibles (public, sans token) ───
// Utilisé par la watchlist : forex, crypto, indices synthétiques.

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

    // active_symbols est un appel public : pas besoin du token du compte.
    const client = new DerivClient(null);
    try {
      const instruments = await client.getInstruments();
      return NextResponse.json({ instruments });
    } finally {
      client.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('Broker instruments error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
