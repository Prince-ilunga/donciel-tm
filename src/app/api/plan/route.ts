import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// ─── Documents de plan : "plan" (Plan de trading) ou "process" (Process) ──
const DOC_IDS = new Set(['plan', 'process']);
const DEFAULT_TITLES: Record<string, string> = {
  plan: 'Mon Plan de Trading',
  process: 'Mon Process de Trading',
};

function parseDoc(value: unknown): string {
  return typeof value === 'string' && DOC_IDS.has(value) ? value : 'plan';
}

// ─── GET: load the user's plan document (create an empty one if missing) ──
export async function GET(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const docId = parseDoc(request.nextUrl.searchParams.get('doc'));
    let doc = await db.planDocument.findUnique({
      where: { userId_doc: { userId: result.user.id, doc: docId } },
    });

    if (!doc) {
      doc = await db.planDocument.create({
        data: { userId: result.user.id, doc: docId, title: DEFAULT_TITLES[docId] },
      });
    }

    let blocks: unknown[] = [];
    try {
      blocks = JSON.parse(doc.blocks || '[]');
    } catch {
      blocks = [];
    }

    return NextResponse.json({
      ok: true,
      id: doc.id,
      title: doc.title,
      blocks,
      updatedAt: doc.updatedAt,
    });
  } catch (error) {
    console.error('Plan GET error:', error);
    return NextResponse.json(
      { ok: false, error: 'Erreur lors du chargement du plan' },
      { status: 500 }
    );
  }
}

// ─── PUT: save the user's plan document ──────────────────────────────────
export async function PUT(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    // Compte démo : lecture seule
    const demoGuard = demoReadonlyGuard(result.user?.email);
    if (demoGuard) return demoGuard;

    const body = await request.json();
    const docId = parseDoc(body.doc);
    const title = typeof body.title === 'string' && body.title.trim()
      ? body.title.slice(0, 200)
      : DEFAULT_TITLES[docId];
    const blocks = Array.isArray(body.blocks) ? body.blocks : [];

    // Light validation: each block must have an id and a known type.
    const ALLOWED = new Set([
      'h1', 'h2', 'h3', 'paragraph', 'bullet', 'numbered', 'quote',
      'callout', 'divider', 'image', 'tradingview', 'code',
    ]);
    const cleanBlocks = blocks
      .filter((b: any) => b && typeof b.id === 'string' && ALLOWED.has(b.type))
      .slice(0, 1000);

    const serialized = JSON.stringify(cleanBlocks);

    const doc = await db.planDocument.upsert({
      where: { userId_doc: { userId: result.user.id, doc: docId } },
      update: { title, blocks: serialized },
      create: { userId: result.user.id, doc: docId, title, blocks: serialized },
    });

    return NextResponse.json({ ok: true, updatedAt: doc.updatedAt });
  } catch (error) {
    console.error('Plan PUT error:', error);
    return NextResponse.json(
      { ok: false, error: 'Erreur lors de la sauvegarde du plan' },
      { status: 500 }
    );
  }
}
