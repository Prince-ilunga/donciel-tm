import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';
import { parseTicket, friendlyDerivError } from '@/lib/broker/trading';
import { DerivError } from '@/lib/broker/deriv';

// ─── POST : aperçu d'un contrat (proposal) — AUCUN ordre placé ───
// Retourne le prix demandé, le payout potentiel et le spot courant.

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const { id } = await params;
    const account = await db.brokerAccount.findFirst({ where: { id, userId: result.user.id } });
    if (!account) {
      return NextResponse.json({ error: 'Compte broker non trouvé' }, { status: 404 });
    }
    if (account.status === 'disabled') {
      return NextResponse.json({ error: 'Compte broker désactivé' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parseTicket(body, account.currency);
    if (!parsed.ok || !parsed.ticket) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const token = decryptSecret(account.credentialsEncrypted);
    const client = createAccountClient(token);
    try {
      const proposal = await client.proposeContract(parsed.ticket);
      const balance = await client.getBalance().catch(() => null);
      return NextResponse.json({
        proposal,
        balance: balance?.balance ?? account.balance,
        currency: account.currency,
        isVirtual: account.isVirtual,
      });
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
    console.error('Broker propose error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
