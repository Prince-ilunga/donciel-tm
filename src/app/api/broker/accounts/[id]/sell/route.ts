import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';
import { friendlyDerivError } from '@/lib/broker/trading';
import { DerivError } from '@/lib/broker/deriv';

// ─── POST : clôture anticipée d'une position ouverte (sell at market) ───
// Body : { contractId, confirm: true } — double confirmation requise.

export async function POST(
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
    if (account.status === 'disabled') {
      return NextResponse.json({ error: 'Compte broker désactivé' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const contractId = String(body?.contractId || '').trim();
    if (!contractId || !/^\d{1,20}$/.test(contractId)) {
      return NextResponse.json({ error: 'contractId invalide' }, { status: 400 });
    }
    if (body?.confirm !== true) {
      return NextResponse.json(
        { error: 'Confirmation explicite requise (confirm: true).' },
        { status: 400 }
      );
    }

    const token = decryptSecret(account.credentialsEncrypted);
    const client = createAccountClient(token);
    try {
      const sell = await client.sellContract(contractId);
      if (sell.balanceAfter !== undefined) {
        await db.brokerAccount
          .update({
            where: { id: account.id },
            data: {
              balance: sell.balanceAfter,
              equity: sell.balanceAfter,
              lastSyncAt: new Date(),
            },
          })
          .catch(() => undefined);
      }
      return NextResponse.json({ sell });
    } catch (e) {
      if (e instanceof DerivError) {
        return NextResponse.json(
          { error: friendlyDerivError(e.code, e.message), code: e.code },
          { status: 400 }
        );
      }
      const message = e instanceof Error ? e.message : 'Erreur Deriv';
      return NextResponse.json({ error: message }, { status: 502 });
    } finally {
      client.close();
    }
  } catch (error) {
    console.error('Broker sell error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
