import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import type { Prisma } from '@prisma/client';

// ─── DONCIEL CHART PRO : workspaces de charte nommés ───
// GET    : liste (métadonnées) de l'utilisateur
// POST   : création { name, payload }
// Chaque utilisateur ne voit que les siens (scoped par userId).

const MAX_WORKSPACES = 20;
const MAX_JSON_BYTES = 512 * 1024;

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) return NextResponse.json({ error: result.error }, { status: 401 });
    if (!result.user) return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const workspaces = await db.chartWorkspace.findMany({
      where: { userId: result.user.id },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true, name: true, symbol: true, timeframe: true,
        chartType: true, isDefault: true, updatedAt: true,
      },
    });
    return NextResponse.json({ workspaces });
  } catch (error) {
    console.error('Chart workspaces GET error:', error);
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
    const payload = body?.payload;
    if (!name) return NextResponse.json({ error: 'Nom requis' }, { status: 400 });
    if (!payload || typeof payload !== 'object') {
      return NextResponse.json({ error: 'payload requis' }, { status: 400 });
    }
    const jsonSize = JSON.stringify(payload).length;
    if (jsonSize > MAX_JSON_BYTES) {
      return NextResponse.json({ error: 'Workspace trop volumineux (max 512 Ko)' }, { status: 413 });
    }

    const count = await db.chartWorkspace.count({ where: { userId: result.user.id } });
    if (count >= MAX_WORKSPACES) {
      return NextResponse.json({ error: `Maximum ${MAX_WORKSPACES} workspaces` }, { status: 400 });
    }

    const p = payload as {
      symbol?: string; timeframe?: number; chartType?: string;
      indicators?: unknown; drawings?: unknown; panelConfig?: unknown;
    };
    const data: Prisma.ChartWorkspaceCreateInput = {
      name,
      symbol: String(p.symbol || 'frxXAUUSD').slice(0, 40),
      timeframe: Number(p.timeframe) > 0 ? Number(p.timeframe) : 3600,
      chartType: String(p.chartType || 'candles').slice(0, 20),
      indicators: (p.indicators ?? []) as Prisma.InputJsonValue,
      drawings: (p.drawings ?? {}) as Prisma.InputJsonValue,
      panelConfig: (p.panelConfig ?? {}) as Prisma.InputJsonValue,
      isDefault: body?.isDefault === true,
      user: { connect: { id: result.user.id } },
    };

    const workspace = await db.chartWorkspace.upsert({
      where: { userId_name: { userId: result.user.id, name } },
      update: {
        symbol: data.symbol, timeframe: data.timeframe, chartType: data.chartType,
        indicators: data.indicators, drawings: data.drawings,
        panelConfig: data.panelConfig, isDefault: data.isDefault ?? false,
      },
      create: data,
    });
    return NextResponse.json({ workspace }, { status: 201 });
  } catch (error) {
    console.error('Chart workspaces POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
