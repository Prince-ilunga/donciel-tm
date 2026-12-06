import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { DerivClient } from '@/lib/broker/deriv';
import { isDerivTokenError } from '@/lib/broker/account-status';

// ─── Solde du compte broker (Deriv) ───
// GET : solde frais via authorize + balance, mise à jour en base.
// Le token chiffré est déchiffré côté serveur uniquement, jamais renvoyé.

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error || !result.user)
      return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const account = await db.brokerAccount.findFirst({
      where: { userId: result.user.id, platform: 'DERIV' },
      select: { id: true, credentialsEncrypted: true, loginId: true, currency: true },
    });
    if (!account)
      return NextResponse.json({ error: 'Aucun compte broker connecté' }, { status: 404 });

    const token = decryptSecret(account.credentialsEncrypted);
    const client = new DerivClient(token);
    try {
      const balance = await client.getBalance();
      const updated = await db.brokerAccount.update({
        where: { id: account.id },
        data: {
          balance: balance?.balance ?? null,
          currency: balance?.currency || account.currency,
          status: 'active',
          lastError: null,
          lastSyncAt: new Date(),
        },
        select: { balance: true, currency: true, lastSyncAt: true, status: true },
      });
      return NextResponse.json({ ok: true, loginId: account.loginId, ...updated });
    } finally {
      client.close();
    }
  } catch (error) {
    if (isDerivTokenError(error)) {
      // Token révoqué côté Deriv : on marque le compte en erreur (la déconnexion reste manuelle).
      try {
        const result = await getAuthUser();
        if (result.user) {
          await db.brokerAccount.updateMany({
            where: { userId: result.user.id, platform: 'DERIV' },
            data: { status: 'error', lastError: 'Token invalide ou révoqué' },
          });
        }
      } catch { /* l'erreur primaire prime */ }
      return NextResponse.json(
        { error: 'Token Deriv invalide ou révoqué — déconnecte puis reconnecte ton compte.' },
        { status: 409 }
      );
    }
    console.error('Broker balance error:', error);
    return NextResponse.json({ error: 'Impossible de récupérer le solde Deriv' }, { status: 502 });
  }
}
