import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── Analyses sauvegardées (Phase 1 : API + stockage) ───
// GET  : liste des analyses de l'utilisateur
// POST : nouvelle analyse { symbol, timeframe?, direction?, title?, notes?, data?, snapshotUrl? }
// L'éditeur graphique complet arrive en Phase 3 ; l'API est prête dès maintenant.

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const analyses = await db.analysis.findMany({
      where: { userId: result.user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return NextResponse.json({ analyses });
  } catch (error) {
    console.error('Analyses GET error:', error);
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

    // Limite : 100 analyses par utilisateur.
    const count = await db.analysis.count({ where: { userId: result.user.id } });
    if (count >= 100) {
      return NextResponse.json({ error: 'Maximum 100 analyses sauvegardées' }, { status: 400 });
    }

    const analysis = await db.analysis.create({
      data: {
        userId: result.user.id,
        symbol,
        timeframe: body?.timeframe || null,
        direction: ['LONG', 'SHORT', 'NEUTRAL'].includes(body?.direction) ? body.direction : null,
        title: (body?.title || '').trim() || null,
        notes: body?.notes || null,
        data: body?.data ?? null,
        snapshotUrl: body?.snapshotUrl || null,
      },
    });

    return NextResponse.json({ analysis });
  } catch (error) {
    console.error('Analyses POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
