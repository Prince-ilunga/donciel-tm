// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — registre des sources de marché.
// - Chaîne ORDONNÉE de sources (MarketSource) : la première
//   utilisable gagne, la charte bascule sur la suivante en cas
//   d'échec réel (chargement impossible) — « multi-brokers ».
// - Ajouter un broker = 1 adaptateur MarketSource + 1 entrée
//   dans buildSourceChain() ci-dessous. Aucune autre retouche.
// - Source active : « Marchés publics » (Yahoo Finance, cours
//   réels sans clé) — le flux Deriv n'est plus utilisé par la
//   charte : Cloudflare bloque l'egress datacenter (520) et le
//   WS navigateur n'est pas fiable sur tous les réseaux mobiles.
//   L'univers Deriv reste couvert par l'onglet « Deriv Officiel »
//   et la connexion de compte (exécution, hors charte).
// - NEXT_PUBLIC_DERIV_FEED (compat) : conservé mais sans effet —
//   toutes les compositions aboutissent à la même chaîne.
// ═════════════════════════════════════════════════════════════

import { PublicServerSource } from './publicServer';
import type { MarketSource } from './types';

export type SourceMode = 'browser' | 'server' | 'auto';

/**
 * Chaîne de sources ordonnée avec sélection par sonde et bascule
 * d'aiguillage (failover) en cas d'échec de la source active.
 */
export class SourceChain {
  private idx = 0;

  constructor(private readonly sources: MarketSource[]) {
    if (sources.length === 0) throw new Error('Aucune source de marché configurée');
  }

  /** Source actuellement active. */
  get active(): MarketSource {
    return this.sources[this.idx];
  }

  get label(): string {
    return this.active.label;
  }

  /** Reste-t-il une source suivante ? Si oui, bascule dessus. */
  failover(): boolean {
    if (this.idx >= this.sources.length - 1) return false;
    this.idx++;
    return true;
  }

  /**
   * Sélectionne la première source joignable : sonde séquentielle ;
   * une source sans sonde est retenue immédiatement (test réel au
   * premier chargement — l'échec déclenchera la bascule). Toutes les
   * sondes échouent → dernière source (l'erreur sera affichée).
   */
  async selectFirst(timeoutMs = 10000): Promise<void> {
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      if (!s.probe) {
        this.idx = i;
        return;
      }
      try {
        await s.probe(timeoutMs);
        this.idx = i;
        return;
      } catch {
        /* source injoignable depuis ce contexte → suivante */
      }
    }
    this.idx = this.sources.length - 1;
  }
}

/** Mode de composition de la chaîne (variable d'environnement). */
export function sourceModeFromEnv(): SourceMode {
  const raw = (process.env.NEXT_PUBLIC_DERIV_FEED || 'auto').toLowerCase();
  return raw === 'browser' || raw === 'server' ? (raw as SourceMode) : 'auto';
}

/**
 * Registre : construit la chaîne des sources disponibles.
 * ⬇️ ORDRE = priorité. Pour brancher un nouveau broker : créer son
 * adaptateur MarketSource puis l'insérer dans les listes ci-dessous.
 */
export function buildSourceChain(mode?: SourceMode): SourceChain {
  void mode; // compat : les modes ne différencient plus la chaîne

  // ── Adaptateurs enregistrés ─────────────────────────────────
  const publicSources: MarketSource[] = [new PublicServerSource()];
  // Nouveau broker : [...publicSources, new MonBrokerSource()]

  return new SourceChain(publicSources);
}
