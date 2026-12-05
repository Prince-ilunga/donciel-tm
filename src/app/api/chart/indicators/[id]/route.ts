import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── DONCIEL INDICATOR LAB : un indicateur personnalisé ───
// PUT    : mise à jour { code?, name? } (version incrémentée)
// DELETE : suppression

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const guard = demoReadonlyGuard(result.user.email);
    if (guard) return guard;

    const existing = await db.customIndicator.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Indicateur introuvable' }, { status: 404 });

    const body = await request.json();
    const data: { code?: string; name?: string; version: { increment: number } } = { version: { increment: 1 } };
    if (body?.code !== undefined) {
      const code = String(body.code);
      if (Buffer.byteLength(code, 'utf8') > 32 * 1024) {
        return NextResponse.json({ error: 'Code trop long (max 32 Ko)' }, { status: 413 });
      }
      data.code = code;
    }
    if (body?.name) data.name = String(body.name).trim().slice(0, 60);

    const indicator = await db.customIndicator.update({ where: { id }, data });
    return NextResponse.json({ indicator });
  } catch (error) {
    console.error('Custom indicator PUT error:', error);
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

    const existing = await db.customIndicator.findFirst({ where: { id, userId: result.user.id } });
    if (!existing) return NextResponse.json({ error: 'Indicateur introuvable' }, { status: 404 });
    await db.customIndicator.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Custom indicator DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
