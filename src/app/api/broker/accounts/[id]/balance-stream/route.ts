import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { decryptSecret } from '@/lib/broker/crypto';
import { createAccountClient, DerivError } from '@/lib/broker/deriv';
import type { BrokerBalanceUpdate } from '@/lib/broker/types';

// ─── GET : flux SSE du solde EN DIRECT (abonnement Deriv balance) ───
// Événements : open, balance { balance, currency, loginId }, hb, error
// Le solde est aussi persisté en base (au 1er event puis toutes les 30 s).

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
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let unsub: (() => void) | null = null;
        let lastPersist = 0;
        let latest: BrokerBalanceUpdate | null = null;

        const send = (event: string, data: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          } catch { /* stream déjà fermé */ }
        };

        const persist = async (b: BrokerBalanceUpdate) => {
          const now = Date.now();
          if (now - lastPersist < 30000) return;
          lastPersist = now;
          try {
            await db.brokerAccount.update({
              where: { id: account.id },
              data: {
                balance: b.balance,
                equity: b.balance,
                currency: b.currency,
                lastSyncAt: new Date(),
                status: 'active',
                lastError: null,
              },
            });
          } catch { /* persistance best-effort */ }
        };

        const client = createAccountClient(token);
        try {
          unsub = await client.subscribeBalance((b) => {
            latest = b;
            send('balance', b);
            void persist(b);
          });
          send('open', { accountId: account.id, label: account.label, currency: account.currency });
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Souscription balance impossible';
          // Token révoqué/expiré (erreur Deriv explicite) → compte en erreur.
          // Erreur réseau transitoire (ex : 520 Cloudflare) → on ne touche
          // pas au statut : le navigateur réessaiera naturellement.
          if (e instanceof DerivError) {
            try {
              await db.brokerAccount.update({
                where: { id: account.id },
                data: { status: 'error', lastError: message.slice(0, 500) },
              });
            } catch { /* ignore */ }
          }
          send('error', { message });
          client.close();
          try { controller.close(); } catch { /* ignore */ }
          closed = true;
          return;
        }

        const heartbeat = setInterval(() => send('hb', { t: Date.now() }), 15000);

        const cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          try { unsub?.(); } catch { /* ignore */ }
          // Dernière persistance du solde connu.
          const b = latest;
          if (b) {
            void db.brokerAccount
              .update({
                where: { id: account.id },
                data: { balance: b.balance, equity: b.balance, currency: b.currency, lastSyncAt: new Date() },
              })
              .catch(() => undefined);
          }
          client.close();
          try { controller.close(); } catch { /* ignore */ }
        };

        request.signal.addEventListener('abort', cleanup);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    console.error('Broker balance stream error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
