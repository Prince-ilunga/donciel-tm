import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

// ─── DONCIEL INDICATOR LAB : indicateurs personnalisés ───
// GET  : liste de l'utilisateur
// POST : création { name, code } (limite 32 Ko, 25 indicateurs)

const MAX_INDICATORS = 25;
const MAX_CODE_BYTES = 32 * 1024;

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const indicators = await db.customIndicator.findMany({
      where: { userId: result.user.id },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, code: true, version: true, createdAt: true, updatedAt: true },
    });
    return NextResponse.json({ indicators });
  } catch (error) {
    console.error('Custom indicators GET error:', error);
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
    const name = String(body?.name || '').trim().slice(0, 60);
    const code = String(body?.code || '');
    if (!name) return NextResponse.json({ error: 'Nom requis' }, { status: 400 });
    if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
      return NextResponse.json({ error: 'Code trop long (max 32 Ko)' }, { status: 413 });
    }

    const count = await db.customIndicator.count({ where: { userId: result.user.id } });
    if (count >= MAX_INDICATORS) {
      return NextResponse.json({ error: `Maximum ${MAX_INDICATORS} indicateurs personnalisés` }, { status: 400 });
    }

    const indicator = await db.customIndicator.upsert({
      where: { userId_name: { userId: result.user.id, name } },
      update: { code, version: { increment: 1 } },
      create: { name, code, user: { connect: { id: result.user.id } } },
    });
    return NextResponse.json({ indicator }, { status: 201 });
  } catch (error) {
    console.error('Custom indicators POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
