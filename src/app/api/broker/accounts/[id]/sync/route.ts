import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';
import { isDerivTokenError, errorMessageFor } from '@/lib/broker/account-status';
import { normalizePair } from '@/lib/broker/symbols';
import { deriveSessionFromISO, formatDuration } from '@/lib/import-parser';

// ─── POST : synchronisation des trades Deriv clôturés → journal ───
// Import auto en brouillons « à compléter » :
//   - date, paire, direction, entry/exit, P&L, durée, compte → automatiques
//   - session, condition de marché, timeframe → déduits par défaut
//   - setup, émotions, confluences, captures → à compléter par l'utilisateur
// Anti-doublons via brokerPositionId (contract_id Deriv).

const TZ = process.env.APP_TIMEZONE || 'Africa/Kinshasa';

/** HH:mm (heure locale du trader) à partir d'un epoch en secondes. */
function hhmm(epochSeconds: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochSeconds * 1000));
}

function resultFor(pnl: number | null): 'WIN' | 'LOSS' | 'BE' | null {
  if (pnl === null || pnl === undefined) return null;
  if (pnl > 0) return 'WIN';
  if (pnl < 0) return 'LOSS';
  return 'BE';
}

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

    const { searchParams } = new URL(request.url);
    const limit = Math.min(Number(searchParams.get('limit') || 50), 100);

    const token = decryptSecret(account.credentialsEncrypted);
    const client = createAccountClient(token);

    try {
      const closed = await client.getClosedTrades(limit);

      let created = 0;
      let skipped = 0;

      for (const t of closed) {
        // Anti-doublon (index unique userId + brokerPositionId).
        const existing = await db.trade.findUnique({
          where: {
            userId_brokerPositionId: {
              userId: result.user.id,
              brokerPositionId: t.positionId,
            },
          },
          select: { id: true },
        });
        if (existing) {
          skipped++;
          continue;
        }

        const purchaseMs = t.purchaseTime * 1000;
        const sellMs = t.sellTime ? t.sellTime * 1000 : null;
        const result_ = resultFor(t.pnl);

        await db.trade.create({
          data: {
            userId: result.user.id,
            date: new Date(purchaseMs),
            pair: normalizePair(t.symbol),
            direction: t.direction,
            session: deriveSessionFromISO(new Date(purchaseMs).toISOString()),
            marketCondition: 'CONTINUATION',
            timeframe: 'M5',
            entryPrice: t.entryPrice || 0,
            stopLoss: 0,
            takeProfit: 0,
            exitPrice: t.exitPrice,
            entryTime: hhmm(t.purchaseTime),
            exitTime: t.sellTime ? hhmm(t.sellTime) : null,
            duration: sellMs && sellMs >= purchaseMs ? formatDuration(purchaseMs, sellMs) : null,
            lotSize: null,
            rr: null,
            pnl: t.pnl,
            result: result_,
            importSource: 'DERIV_API',
            accountName: account.label,
            brokerAccountId: account.id,
            brokerPositionId: t.positionId,
          },
        });
        created++;
      }

      // Balance + dernière synchro.
      try {
        const b = await client.getBalance();
        await db.brokerAccount.update({
          where: { id: account.id },
          data: {
            lastSyncAt: new Date(),
            balance: b?.balance ?? account.balance,
            status: 'active',
            lastError: null,
          },
        });
      } catch { /* balance optionnelle */ }

      return NextResponse.json({ created, skipped, checked: closed.length });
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
    console.error('Broker sync error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
