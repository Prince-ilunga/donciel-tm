import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { displayNameFor } from '@/lib/broker/symbols';

// ─── Watchlist / favoris de l'utilisateur ───
// GET    : liste triée
// POST   : ajouter un favori { symbol, displayName?, source? }
// DELETE : retirer un favori ?symbol=frxXAUUSD

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const items = await db.watchlistItem.findMany({
      where: { userId: result.user.id },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    return NextResponse.json({ items });
  } catch (error) {
    console.error('Watchlist GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const readonlyGuard = demoReadonlyGuard(result.user.email);
    if (readonlyGuard) return readonlyGuard;

    const body = await request.json();
    const symbol: string = (body?.symbol || '').trim();
    if (!symbol) {
      return NextResponse.json({ error: 'Symbole requis' }, { status: 400 });
    }
    const source: string = ['DERIV', 'TRADINGVIEW', 'MANUAL'].includes(body?.source)
      ? body.source
      : symbol.startsWith('frx') || symbol.startsWith('cry') || symbol.startsWith('R_') ||
        symbol.startsWith('BOOM') || symbol.startsWith('CRASH') || symbol === 'STEP_IDX'
        ? 'DERIV'
        : 'TRADINGVIEW';
    const displayName = (body?.displayName || '').trim() || displayNameFor(symbol);

    // Limite : 30 favoris.
    const count = await db.watchlistItem.count({ where: { userId: result.user.id } });
    if (count >= 30) {
      return NextResponse.json({ error: 'Maximum 30 favoris' }, { status: 400 });
    }

    const item = await db.watchlistItem.upsert({
      where: { userId_symbol: { userId: result.user.id, symbol } },
      update: { displayName, source },
      create: {
        userId: result.user.id,
        symbol,
        displayName,
        source,
        order: count,
      },
    });

    return NextResponse.json({ item });
  } catch (error) {
    console.error('Watchlist POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const readonlyGuard = demoReadonlyGuard(result.user.email);
    if (readonlyGuard) return readonlyGuard;

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol');
    if (!symbol) {
      return NextResponse.json({ error: 'Paramètre symbol requis' }, { status: 400 });
    }

    await db.watchlistItem.deleteMany({
      where: { userId: result.user.id, symbol },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Watchlist DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
