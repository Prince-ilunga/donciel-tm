import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── DONCIEL CHART PRO : une alerte ───
// PUT    : mise à jour { name?, condition?, active?, symbol?, timeframe? }
// PATCH  : enregistre un déclenchement (push dans triggerHistory) — { price, value }
// DELETE : suppression

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const existing = await db.chartAlert.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Alerte introuvable' }, { status: 404 });

    const body = await request.json();
    const data: {
      name?: string; symbol?: string; timeframe?: number;
      condition?: object; active?: boolean;
    } = {};
    if (body?.name) data.name = String(body.name).trim().slice(0, 80);
    if (body?.symbol) data.symbol = String(body.symbol).trim().slice(0, 40);
    if (Number(body?.timeframe) > 0) data.timeframe = Number(body.timeframe);
    if (body?.condition && typeof body.condition === 'object') data.condition = body.condition;
    if (body?.active !== undefined) data.active = body.active === true;

    const alert = await db.chartAlert.update({ where: { id }, data });
    return NextResponse.json({ alert });
  } catch (error) {
    console.error('Chart alert PUT error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const existing = await db.chartAlert.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Alerte introuvable' }, { status: 404 });

    const body = await request.json();
    const price = Number(body?.price);
    const value = Number(body?.value ?? price);
    if (!Number.isFinite(price)) {
      return NextResponse.json({ error: 'price requis' }, { status: 400 });
    }

    const history = Array.isArray(existing.triggerHistory)
      ? (existing.triggerHistory as Array<{ at: number; price: number; value: number }>)
      : [];
    const entry = { at: Date.now(), price, value: Number.isFinite(value) ? value : price };
    const trimmed = [...history, entry].slice(-50); // garde les 50 derniers

    const alert = await db.chartAlert.update({
      where: { id },
      data: {
        triggerHistory: trimmed,
        lastTriggeredAt: new Date(entry.at),
      },
    });
    return NextResponse.json({ alert });
  } catch (error) {
    console.error('Chart alert PATCH error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const existing = await db.chartAlert.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Alerte introuvable' }, { status: 404 });
    await db.chartAlert.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Chart alert DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
