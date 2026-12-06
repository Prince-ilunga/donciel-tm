// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — registre des sources de marché.
// - Chaîne ORDONNÉE de sources (MarketSource) : la première
//   utilisable gagne, la charte bascule sur la suivante en cas
//   d'échec réel (chargement impossible) — « multi-brokers ».
// - Ajouter un broker = 1 adaptateur MarketSource + 1 entrée
//   dans buildSourceChain() ci-dessous. Aucune autre retouche.
// - NEXT_PUBLIC_DERIV_FEED (compat) :
//     · browser → sources navigateur uniquement
//     · server  → relais serveur uniquement (harnais de tests)
//     · auto    → défaut : toutes les sources, sonde puis repli
// ═════════════════════════════════════════════════════════════

import { DerivBrowserSource } from './derivBrowser';
import { DerivServerSource } from './derivServer';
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
  const m = mode ?? sourceModeFromEnv();

  // ── Adaptateurs enregistrés ─────────────────────────────────
  const browserSources: MarketSource[] = [new DerivBrowserSource()];
  const serverSources: MarketSource[] = [new DerivServerSource()];
  // Nouveau broker navigateur : [...browserSources, new MonBrokerSource()]
  // Nouveau broker serveur  : [...serverSources,  new MonBrokerSource()]

  if (m === 'browser') return new SourceChain(browserSources);
  // Mode forcé serveur : le flux navigateur reste en bout de chaîne —
  // si l'egress du serveur ne peut pas joindre Deriv (520 Cloudflare),
  // la charte bascule quand même sur le WS direct de l'utilisateur.
  if (m === 'server') return new SourceChain([...serverSources, ...browserSources]);
  return new SourceChain([...browserSources, ...serverSources]);
}
