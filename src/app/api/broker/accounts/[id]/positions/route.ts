import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';
import { isDerivTokenError, errorMessageFor } from '@/lib/broker/account-status';

// ─── GET : positions ouvertes Deriv (LECTURE SEULE) ───
// Portfolio + enrichment proposal_open_contract. Aucune clôture possible
// depuis DONCIEL TM : le trading se fait uniquement sur la plateforme Deriv.

export async function GET(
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

    const token = decryptSecret(account.credentialsEncrypted);
    const client = createAccountClient(token);
    try {
      const positions = await client.getPositions();
      let balance = account.balance;
      try {
        const b = await client.getBalance();
        if (b) balance = b.balance;
      } catch { /* balance indisponible : on garde le cache */ }

      await db.brokerAccount.update({
        where: { id: account.id },
        data: {
          balance: typeof balance === 'number' ? balance : account.balance,
          currency: positions[0]?.currency || account.currency,
          lastSyncAt: new Date(),
          status: 'active',
          lastError: null,
        },
      });

      return NextResponse.json({ positions, balance, currency: account.currency });
    } catch (e) {
      // Token révoqué/expiré → compte en erreur. Coupure réseau transitoire
      // (ex : 520 Cloudflare) → le statut du compte est préservé.
      const message = errorMessageFor(e);
      if (isDerivTokenError(e)) {
        await db.brokerAccount.update({
          where: { id: account.id },
          data: { status: 'error', lastError: message.slice(0, 500) },
        });
      }
      return NextResponse.json({ error: message }, { status: 502 });
    } finally {
      client.close();
    }
  } catch (error) {
    console.error('Broker positions error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
