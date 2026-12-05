import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';
import { parseTicket, friendlyDerivError } from '@/lib/broker/trading';
import { DerivError } from '@/lib/broker/deriv';

// ─── POST : exécution d'un ordre DTrader (proposal → buy) ───
// Garde-fous :
// 1. Auth + compte appartenant à l'utilisateur connecté
// 2. demoReadonlyGuard (compte démo de l'app = lecture seule)
// 3. Double confirmation serveur : body.confirm === true requis
//    (le ticket passe déjà par l'aperçu + la boîte de confirmation côté UI)
// 4. Scope "trade" (Commerce) vérifié par DerivClient.buyContract
// Le prix est re-quoté côté serveur au moment du buy (prix frais).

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
    if (!body || body.confirm !== true) {
      return NextResponse.json(
        { error: 'Confirmation explicite requise (confirm: true) — passe par la boîte de confirmation.' },
        { status: 400 }
      );
    }

    const parsed = parseTicket(body, account.currency);
    if (!parsed.ok || !parsed.ticket) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const token = decryptSecret(account.credentialsEncrypted);
    const client = createAccountClient(token);
    try {
      const buy = await client.buyContract(parsed.ticket);

      // Persistance du solde après exécution.
      if (buy.balanceAfter !== undefined) {
        await db.brokerAccount
          .update({
            where: { id: account.id },
            data: {
              balance: buy.balanceAfter,
              equity: buy.balanceAfter,
              lastSyncAt: new Date(),
              status: 'active',
              lastError: null,
            },
          })
          .catch(() => undefined);
      }

      return NextResponse.json({ buy });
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
    console.error('Broker buy error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
