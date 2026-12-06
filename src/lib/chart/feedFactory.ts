// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — fabrique de DataFeed (source de données).
// - NEXT_PUBLIC_DERIV_FEED :
//     · browser → flux navigateur direct (WS public Deriv)
//     · server  → routes API existantes (comportement historique)
//     · auto    → défaut : sonde le WS navigateur (garde 10 s) puis
//                 repli transparent sur les routes serveur.
// - Le harnais de tests règle la valeur sur « server » pour garder
//   le comportement entièrement déterministe.
// - Aucune donnée ni secret sensible : les deux implémentations
//   exposent la même surface DataFeed pour les composants.
// ═════════════════════════════════════════════════════════════

import { DataFeed } from './feed';
import { BrowserDerivFeed } from './browserFeed';
import { getDerivWs } from './derivWs';
import type { FeedEvents } from './feed';

export type FeedMode = 'browser' | 'server' | 'auto';

/** Garde du sondage WS en mode auto (ms). */
const AUTO_PROBE_TIMEOUT_MS = 10000;

export async function createFeed(symbol: string, tfSeconds: number, events: FeedEvents = {}): Promise<DataFeed> {
  const raw = (process.env.NEXT_PUBLIC_DERIV_FEED || 'auto').toLowerCase();
  const mode: FeedMode = raw === 'browser' || raw === 'server' ? (raw as FeedMode) : 'auto';

  if (mode === 'server') return new DataFeed(symbol, tfSeconds, events);
  if (mode === 'browser') return new BrowserDerivFeed(symbol, tfSeconds, events);

  // auto : sonde la connexion WS navigateur avant d'engager le flux.
  try {
    await getDerivWs().connect(AUTO_PROBE_TIMEOUT_MS);
    return new BrowserDerivFeed(symbol, tfSeconds, events);
  } catch {
    // WS navigateur indisponible (pare-feu, extension, réseau) :
    // repli transparent sur les routes serveur existantes.
    return new DataFeed(symbol, tfSeconds, events);
  }
}
