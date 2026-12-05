import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { acquirePublicQuotes } from '@/lib/broker/deriv';
import { displayNameFor } from '@/lib/broker/symbols';

// ─── GET : flux SSE de cotations temps réel (public Deriv, sans token) ───
// Query : ?symbols=frxXAUUSD,frxEURUSD,cryBTCUSD (max 10 symboles)
// Événements : open, quote { symbol, displayName, quote, epoch, pipSize }, hb, error

export async function GET(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const symbols = (searchParams.get('symbols') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    if (symbols.length === 0) {
      return NextResponse.json({ error: 'Paramètre symbols requis' }, { status: 400 });
    }

    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let release: (() => void) | null = null;

        const send = (event: string, data: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          } catch { /* stream déjà fermé */ }
        };

        send('open', { symbols: symbols.map((s) => ({ symbol: s, displayName: displayNameFor(s) })) });

        try {
          release = await acquirePublicQuotes(symbols, (q) => send('quote', q));
        } catch (e) {
          send('error', {
            message: e instanceof Error ? e.message : 'Souscription Deriv impossible',
          });
        }

        const heartbeat = setInterval(() => send('hb', { t: Date.now() }), 15000);

        const cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          try { release?.(); } catch { /* ignore */ }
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
    console.error('Broker quotes SSE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
