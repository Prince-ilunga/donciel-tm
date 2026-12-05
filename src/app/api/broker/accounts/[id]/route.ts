import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { encryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';

// ─── PATCH : renommer / mettre à jour le token / activer-désactiver ───
// ─── DELETE : supprimer le compte broker ──────────────────────────────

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
    const account = await db.brokerAccount.findFirst({ where: { id, userId: result.user.id } });
    if (!account) {
      return NextResponse.json({ error: 'Compte broker non trouvé' }, { status: 404 });
    }

    const body = await request.json();
    const data: Record<string, unknown> = {};

    if (typeof body?.label === 'string' && body.label.trim()) {
      data.label = body.label.trim();
    }
    if (typeof body?.status === 'string' && ['active', 'disabled'].includes(body.status)) {
      data.status = body.status;
      data.lastError = null;
    }
    if (typeof body?.token === 'string' && body.token.trim()) {
      // Nouveau token : test immédiat avant remplacement.
      const client = createAccountClient(body.token.trim());
      const test = await client.testConnection();
      client.close();
      if (!test.ok) {
        return NextResponse.json(
          { error: `Nouveau token invalide : ${test.error}` },
          { status: 400 }
        );
      }
      data.credentialsEncrypted = encryptSecret(body.token.trim());
      data.status = 'active';
      data.lastError = null;
      data.currency = test.currency || account.currency;
      data.balance = test.balance ?? account.balance;
      data.scopes = test.scopes && test.scopes.length > 0 ? test.scopes.join(',') : account.scopes;
      data.isVirtual = test.isVirtual ?? account.isVirtual;
      data.lastSyncAt = new Date();
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Aucune modification fournie' }, { status: 400 });
    }

    const updated = await db.brokerAccount.update({
      where: { id: account.id },
      data,
      select: { id: true, label: true, status: true, currency: true, balance: true, lastSyncAt: true },
    });

    return NextResponse.json({ account: updated });
  } catch (error) {
    console.error('Broker account PATCH error:', error);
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
    const account = await db.brokerAccount.findFirst({ where: { id, userId: result.user.id } });
    if (!account) {
      return NextResponse.json({ error: 'Compte broker non trouvé' }, { status: 404 });
    }

    await db.brokerAccount.delete({ where: { id: account.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Broker account DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
