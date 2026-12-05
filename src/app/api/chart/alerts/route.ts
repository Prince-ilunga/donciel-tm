import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import type { Prisma } from '@prisma/client';

// ─── DONCIEL CHART PRO : alertes de charte ───
// GET    : liste de l'utilisateur
// POST   : création { name, symbol, timeframe, condition }
// Évaluées côté client pendant que l'app est ouverte (limite connue :
// pas d'orchestrateur serveur persistant) ; déclenchements persistés via
// PATCH /api/chart/alerts/[id].

const MAX_ALERTS = 30;

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const alerts = await db.chartAlert.findMany({
      where: { userId: result.user.id },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json({ alerts });
  } catch (error) {
    console.error('Chart alerts GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const body = await request.json();
    const name = String(body?.name || '').trim().slice(0, 80);
    const symbol = String(body?.symbol || '').trim().slice(0, 40);
    const timeframe = Number(body?.timeframe) > 0 ? Number(body.timeframe) : 3600;
    const condition = body?.condition;
    if (!name || !symbol) return NextResponse.json({ error: 'Nom et symbole requis' }, { status: 400 });
    if (!condition || typeof condition !== 'object' || !String(condition.type)) {
      return NextResponse.json({ error: 'Condition invalide' }, { status: 400 });
    }

    const count = await db.chartAlert.count({ where: { userId: result.user.id } });
    if (count >= MAX_ALERTS) {
      return NextResponse.json({ error: `Maximum ${MAX_ALERTS} alertes` }, { status: 400 });
    }

    const alert = await db.chartAlert.create({
      data: {
        name, symbol, timeframe,
        condition: condition as Prisma.InputJsonValue,
        active: body?.active !== false,
        user: { connect: { id: result.user.id } },
      },
    });
    return NextResponse.json({ alert }, { status: 201 });
  } catch (error) {
    console.error('Chart alerts POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
