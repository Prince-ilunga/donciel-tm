import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── DONCIEL CHART PRO : un workspace (lecture complète / MAJ / suppression) ───
// GET    : payload complet (workspace + dessins + indicateurs)
// PUT    : mise à jour { payload, name?, isDefault? }
// DELETE : suppression

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const workspace = await db.chartWorkspace.findFirst({
      where: { id, userId: result.user.id },
    });
    if (!workspace) return NextResponse.json({ error: 'Workspace introuvable' }, { status: 404 });
    return NextResponse.json({ workspace });
  } catch (error) {
    console.error('Chart workspace GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const existing = await db.chartWorkspace.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Workspace introuvable' }, { status: 404 });

    const body = await request.json();
    const payload = body?.payload;
    if (!payload || typeof payload !== 'object') {
      return NextResponse.json({ error: 'payload requis' }, { status: 400 });
    }
    if (JSON.stringify(payload).length > 512 * 1024) {
      return NextResponse.json({ error: 'Workspace trop volumineux (max 512 Ko)' }, { status: 413 });
    }
    const p = payload as {
      symbol?: string; timeframe?: number; chartType?: string;
      indicators?: unknown; drawings?: unknown; panelConfig?: unknown;
    };

    const workspace = await db.chartWorkspace.update({
      where: { id },
      data: {
        symbol: String(p.symbol || existing.symbol).slice(0, 40),
        timeframe: Number(p.timeframe) > 0 ? Number(p.timeframe) : existing.timeframe,
        chartType: String(p.chartType || existing.chartType).slice(0, 20),
        indicators: (p.indicators ?? []) as object,
        drawings: (p.drawings ?? {}) as object,
        panelConfig: (p.panelConfig ?? {}) as object,
        ...(body?.name ? { name: String(body.name).trim().slice(0, 60) } : {}),
        ...(body?.isDefault !== undefined ? { isDefault: body.isDefault === true } : {}),
      },
    });
    return NextResponse.json({ workspace });
  } catch (error) {
    console.error('Chart workspace PUT error:', error);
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

    const existing = await db.chartWorkspace.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Workspace introuvable' }, { status: 404 });
    await db.chartWorkspace.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Chart workspace DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
