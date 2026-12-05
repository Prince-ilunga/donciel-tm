# DONCIEL CHART PRO — Audit technique & plan d'intégration

> Branche : `feature/donciel-chart-pro` · Date : 2026-12-05 · Phase 1 du plan de développement

## 1. Contexte

DONCIEL CHART PRO est intégré à l'application existante **DONCIEL TM** (https://donciel-trading.vercel.app)
comme un onglet dédié de la navigation, sans reconstruire ni remplacer aucune fonctionnalité existante.

Point de restauration établi **avant toute modification** :

- Branche `backup/main-pre-chart-pro` (= commit `05b9055`, état d'origine de `main`)
- Tag `backup-pre-chart-pro`

## 2. Résultats de l'audit de l'application existante

| Élément | Constat |
|---|---|
| Framework frontend | Next.js 16 (App Router, Turbopack) + React 19 + TypeScript |
| Styles / UI | Tailwind v4 + shadcn/ui (Radix), next-themes (sombre par défaut), lucide-react, react-resizable-panels disponible |
| État global | Zustand (`src/stores/app-store.ts`), navigation par `TabId` + `navItems` dans `src/components/layout/main-app.tsx` |
| Authentification | JWT maison (jose) en cookie httpOnly (`src/lib/auth.ts`), rôles admin, compte démo en lecture seule (`demoReadonlyGuard`) |
| Base de données | Neon PostgreSQL via Prisma 6 — `prisma db push` (pas de dossier migrations) ; exécuté au build Vercel (`vercel.json` : `prisma db push --skip-generate --accept-data-loss`) |
| Données de marché | Client WebSocket Deriv serveur (`src/lib/broker/deriv.ts`), routes REST `/api/broker/candles`, `/api/broker/instruments` (cache 5 min + fallback TradingView), flux SSE `/api/broker/quotes`, watchlist persistée `/api/broker/watchlist` |
| Graphiques | `lightweight-charts ^5.3.0` déjà installé (Apache 2.0), utilisé uniquement par l'ancien onglet « Analyse de Marché » |
| Journal de trading | Trades, captures, playbooks, notes, stats — non touchés par cette intégration |
| Déploiement | Vercel, build `bun install` + `prisma generate && prisma db push && next build` |

### Découvertes clés

1. **La couche de données Deriv est réutilisable telle quelle** — routes protégées par auth, données publiques sans compte. DONCIEL CHART PRO la réutilise (aucune duplication).
2. **`lightweight-charts` v5.3 était déjà une dépendance** — le moteur de rendu est déjà licencié et présent.
3. Les onglets « Analyse de Marché » (`analysis`) et « Comptes & Marchés » (`broker`) n'étaient référencés **que** dans `main-app.tsx`, `app-store.ts`, `i18n.ts` + leurs dossiers de composants — retrait à faible risque.
4. `vercel.json` exécute `prisma db push --accept-data-loss` à chaque déploiement → tout changement de schéma est appliqué automatiquement à Neon lors du déploiement.

## 3. Retrait propre des deux onglets (demande utilisateur, effectué AVANT l'intégration)

| Action | Détail |
|---|---|
| Navigation | Entrées `analysis` + `broker` retirées de `navItems`, imports et cas de rendu supprimés (`main-app.tsx`) |
| Types | `'broker'` / `'analysis'` retirés du `TabId` (`app-store.ts`), `'chart'` ajouté |
| Composants | `src/components/analysis/` (7 fichiers, ~3 270 lignes) et `src/components/broker/` supprimés |
| Routes API orphelines | `/api/broker/accounts/*` (7 routes), `/api/broker/analyses/*` (2 routes) supprimées |
| Routes conservées | `/api/broker/candles`, `/api/broker/instruments`, `/api/broker/quotes`, `/api/broker/watchlist` (réutilisées par CHART PRO) |
| i18n | 148 clés rendues mortes supprimées (fr + en), clé `chartTab` ajoutée ; `analysisScreenshot` **conservée** (autre fonctionnalité) |
| **Base de données** | Tables `BrokerAccount` et `Analysis` **conservées dans Neon** (aucune perte de données). Elles ne sont plus exposées dans l'UI ni l'API. Leur suppression physique est destructive : à faire uniquement sur validation explicite, via une migration dédiée. |

## 4. Plan de développement (phases)

| Phase | Contenu | Statut |
|---|---|---|
| 1 | Audit + backup + branche | ✅ |
| 2 | Retrait onglets analysis/broker + onglet DONCIEL CHART | ✅ |
| 3 | Socle données : pagination historique, volume, agrégation 1w/1mo | ✅ |
| 4 | Navigation historique progressive + contrôles + retour au live | ✅ |
| 5 | Temps réel (SSE Deriv, bougie courante par TF, viewport préservé) | ✅ |
| 6 | Outils de dessin (18 outils) avec persistance | ✅ |
| 7 | Moteur d'indicateurs intégrés (16) | ✅ |
| 8 | DONCIEL INDICATOR LAB (sandbox worker, CRUD, export/import) | ✅ |
| 9 | Alertes + workspaces persistés | ✅ |
| 10 | Performance + responsive mobile | ✅ (base ; benchmarks à compléter en prod) |
| 11 | Tests de non-régression | ✅ (voir RAPPORT-LIVRAISON.md) |
| 12 | Déploiement production | ⏳ **en attente de votre autorisation** |

## 5. Stratégie d'intégration retenue

- **Réutilisation maximale** de l'existant (auth, data layer Deriv, watchlist, design system shadcn, store zustand, i18n FR/EN).
- **Zéro modification** du journal, dashboard, stats, money management, coach IA, playbooks, etc.
- Un seul dossier de composants `src/components/chart/`, une seule bibliothèque `src/lib/chart/`, des routes API dédiées `src/app/api/chart/`.
- Le point d'entrée UI est `ChartTab` branché dans le système d'onglets existant (même pattern que les autres onglets).
