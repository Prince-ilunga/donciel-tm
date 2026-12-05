import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── PATCH / DELETE d'une analyse ───

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const readonlyGuard = demoReadonlyGuard(result.user.email);
    if (readonlyGuard) return readonlyGuard;

    const { id } = await params;
    const analysis = await db.analysis.findFirst({ where: { id, userId: result.user.id } });
    if (!analysis) {
      return NextResponse.json({ error: 'Analyse non trouvée' }, { status: 404 });
    }

    const body = await request.json();
    const data: Record<string, unknown> = {};
    if (typeof body?.title === 'string') data.title = body.title.trim() || null;
    if (typeof body?.notes === 'string') data.notes = body.notes;
    if (typeof body?.timeframe === 'string') data.timeframe = body.timeframe;
    if (['LONG', 'SHORT', 'NEUTRAL'].includes(body?.direction)) data.direction = body.direction;
    if (body?.data !== undefined) data.data = body.data;
    if (typeof body?.snapshotUrl === 'string') data.snapshotUrl = body.snapshotUrl;

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Aucune modification fournie' }, { status: 400 });
    }

    const updated = await db.analysis.update({ where: { id: analysis.id }, data });
    return NextResponse.json({ analysis: updated });
  } catch (error) {
    console.error('Analysis PATCH error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const readonlyGuard = demoReadonlyGuard(result.user.email);
    if (readonlyGuard) return readonlyGuard;

    const { id } = await params;
    const analysis = await db.analysis.findFirst({ where: { id, userId: result.user.id } });
    if (!analysis) {
      return NextResponse.json({ error: 'Analyse non trouvée' }, { status: 404 });
    }

    await db.analysis.delete({ where: { id: analysis.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Analysis DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
