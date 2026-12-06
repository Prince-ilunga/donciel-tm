// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — fabrique de DataFeed (source de données).
// Délègue la composition de la chaîne des sources au registre
// standard (sources/registry.ts) :
// - NEXT_PUBLIC_DERIV_FEED :
//     · browser → sources navigateur uniquement
//     · server  → relais serveur uniquement (harnais de tests)
//     · auto    → défaut : sonde les sources dans l'ordre puis
//                 retient la première joignable ; en cas d'échec
//                 réel au chargement, la charte bascule toute seule
//                 sur la source suivante (multi-brokers).
// - Le harnais de tests règle la valeur sur « server » pour garder
//   le comportement entièrement déterministe.
// - Aucune donnée ni secret sensible : toutes les sources exposent
//   la même surface DataFeed pour les composants.
// ═════════════════════════════════════════════════════════════

import { DataFeed } from './feed';
import { buildSourceChain, sourceModeFromEnv } from './sources/registry';
import type { FeedEvents } from './feed';

/** Garde du sondage des sources en mode auto (ms). */
const AUTO_PROBE_TIMEOUT_MS = 10000;

export async function createFeed(symbol: string, tfSeconds: number, events: FeedEvents = {}): Promise<DataFeed> {
  const chain = buildSourceChain();
  // Sondage uniquement en auto (mode forcé = la source demandée, sans délai).
  if (sourceModeFromEnv() === 'auto') await chain.selectFirst(AUTO_PROBE_TIMEOUT_MS);
  return new DataFeed(symbol, tfSeconds, events, chain);
}
