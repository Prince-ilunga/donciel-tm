import { derivWsUrl } from '@/lib/chart/derivWs';
import type { BrowserValidation } from './connect-validation';

// ═════════════════════════════════════════════════════════════
// Sonde authorize exécutée DANS le navigateur.
//
// Le serveur (Vercel) est bloqué par Cloudflare devant l'API Deriv
// (520 sur l'egress datacenter) ; le navigateur de l'utilisateur
// (IP résidentielle) passe — même mécanisme que le flux de marché
// de la charte. On y envoie le authorize une fois, le temps de la
// connexion du compte, pour obtenir loginid / devise / solde / scopes.
// ═════════════════════════════════════════════════════════════

/**
 * Ouvre un WebSocket éphémère vers Deriv et tente authorize(token).
 * Ne lève jamais : retourne toujours un BrowserValidation exploitable.
 */
export function validateTokenInBrowser(
  token: string,
  url: string = derivWsUrl(),
  timeoutMs = 15000
): Promise<BrowserValidation> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: BrowserValidation, ws?: WebSocket) => {
      if (settled) return;
      settled = true;
      try { ws?.close(); } catch { /* ignore */ }
      resolve(v);
    };
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      resolve({ ok: false, errorCode: 'NetworkError' });
      return;
    }
    const timer = setTimeout(() => finish({ ok: false, errorCode: 'NetworkError' }, ws), timeoutMs);

    ws.onopen = () => {
      ws.send(JSON.stringify({ authorize: token, req_id: 1 }));
    };
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          authorize?: {
            loginid?: string;
            currency?: string;
            balance?: number;
            is_virtual?: number;
            scopes?: string[];
          };
          error?: { code?: string; message?: string };
        };
        clearTimeout(timer);
        if (msg.error?.code) {
          finish({ ok: false, errorCode: msg.error.code }, ws);
          return;
        }
        const a = msg.authorize;
        if (a?.loginid) {
          finish(
            {
              ok: true,
              loginId: a.loginid,
              currency: a.currency || 'USD',
              balance: typeof a.balance === 'number' ? a.balance : undefined,
              isVirtual: a.is_virtual === 1,
              scopes: Array.isArray(a.scopes) ? a.scopes : [],
            },
            ws
          );
        } else {
          finish({ ok: false, errorCode: 'NetworkError' }, ws);
        }
      } catch {
        clearTimeout(timer);
        finish({ ok: false, errorCode: 'NetworkError' }, ws);
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      finish({ ok: false, errorCode: 'NetworkError' }, ws);
    };
    ws.onclose = () => {
      clearTimeout(timer);
      finish({ ok: false, errorCode: 'NetworkError' }, ws);
    };
  });
}
