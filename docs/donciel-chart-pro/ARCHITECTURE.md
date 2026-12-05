# DONCIEL CHART PRO — Architecture & composants

## 1. Vue d'ensemble

```
main-app.tsx (navigation existante)
└── ChartTab (src/components/chart/chart-tab.tsx)
    ├── ChartToolbar          — instrument, TF, types, indicateurs, dessins, workspaces, fullscreen
    ├── ChartCanvas           — moteur de rendu (lightweight-charts v5) + feed + indicateurs + dessins + alertes
    │   ├── DataFeed          — src/lib/chart/feed.ts (REST + pagination + cache + SSE live)
    │   ├── DrawingEngine     — src/lib/chart/drawings.ts (canvas overlay, pont de coordonnées)
    │   └── évaluation d'alertes (prix / RSI / EMA / MACD, réarmement, persistance PATCH)
    ├── WatchlistPanel        — recherche, favoris (/api/broker/watchlist), cotations SSE
    ├── ChartBottomPanel      — indicateurs actifs, dessins, alertes, infos
    ├── IndicatorLab          — DONCIEL INDICATOR LAB (éditeur + sandbox + CRUD)
    └── AlertDialog           — création d'alertes
```

## 2. Modules (indépendants et réutilisables)

| Module | Fichier | Rôle |
|---|---|---|
| Types | `src/lib/chart/types.ts` | ChartCandle, ChartType, IndicatorInstance, Drawing, WorkspacePayload, AlertCondition |
| Timeframes | `src/lib/chart/timeframes.ts` | 11 TF (1m→1mo), agrégation 1w/1mo depuis 1d (frontières lundi UTC / 1er du mois UTC), fusion sans doublons, Heikin Ashi |
| Data feed | `src/lib/chart/feed.ts` | Chargement initial + pagination cursor-based (`end`), cache mémoire partagé par (symbole, TF), marqueur d'exhaustion, SSE temps réel, rollover de bougies |
| Indicateurs | `src/lib/chart/indicators.ts` | 16 définitions autonomes (params par défaut, calc pur) |
| Dessins | `src/lib/chart/drawings.ts` | 18 outils, hit-testing pixel, déplacement/redimension par poignées, undo/redo porté par le store |
| Sandbox SDK | `src/lib/chart/sdk.ts` | Worker isolé (sans réseau), timeout 3 s, validation stricte des sorties |
| Store | `src/stores/chart-store.ts` | État de la charte + historique undo/redo des dessins (50 niveaux) |

## 3. Navigation historique (exigence critique)

1. Chargement initial : 600 bougies (× 2 pour 1w/1mo, agrégées depuis 1d).
2. Quand `range.from < 40` (bord gauche) et que le feed n'est pas exhaust → `loadOlder()` :
   - `end = plus vieille bougie TF − granularité source`, requête `ticks_history` via `/api/broker/candles?end=…`.
   - Validation + normalisation (epochs/OHLC finis, low ≤ high), agrégation 1w/1mo si besoin.
   - Fusion par `Map` sur `time` → zéro doublon, ordre chronologique strict (le client Deriv trie aussi défensivement).
3. **Le viewport est préservé** : `applyDisplayData` capture `getVisibleLogicalRange()` avant `setData` et le rétablit après — aucun saut au live, aucun reset de zoom.
4. Les **ticks live ne déplacent jamais le viewport** : `series.update()` incrémental ; un bouton « Retour au live » (`scrollToRealTime`) n'apparaît que si l'utilisateur a navigué ailleurs.
5. Exhaustion : si une page ne ramène rien de nouveau, le feed est marqué exhaust et ne sollicite plus le serveur (pas de boucle).
6. Contrôles : zoom ±, fit content, aller à une date, retour au live, reset via rechargement du feed (`DataFeed.invalidate`).
7. **Aucune bougie fabriquée** : les périodes indisponibles (rétention du fournisseur) ne sont jamais simulées ; l'état du flux (live / chargement / erreur / historique) est visible dans la charte.

## 4. Temps réel

- Flux SSE existant `/api/broker/quotes` (Deriv `ticks`, hub partagé côté serveur, max 10 symboles) — une seule souscription par charte ; la watchlist en ouvre une dédiée.
- Chaque tick alimente la bougie courante du TF (bucket via `tfBucketStart`, frontières lundi/mois pour 1w/1mo) ; à la frontière suivante la bougie est clôturée.
- Les indicateurs sont recalculés à la clôture de bougie et au chargement d'historique ; pendant les ticks, recalcul throttlé à 300 ms (jamais de recalcul complet par tick sans limite).
- Indicateur de statut visible : point vert « Live », « Chargement… », « Historique… », « Erreur de flux ».

## 5. Indicateurs

- Overlay (pane 0) ou panneaux séparés (panes LWC v5, volume en pane 1 si volume réel).
- Gestion : activer/désactiver, paramètres, couleurs, déplacement pane 0 ↔ pane séparé, suppression — dans le panneau inférieur.
- Les indicateurs dépendant du volume (VWAP, Volume, OBV, MFI) sont **automatiquement masqués** si le flux n'a pas de volume réel (`hasMeaningfulVolume`).
- Structure de marché à **règles explicites** (documentées dans le code) : pivots confirmés N gauche/droite, regroupement ±0,5 ATR pour S/R, cassure du dernier pivot par le close = BOS, première cassure contre la direction dominante = CHoCH. Aucune classification subjective n'est présentée comme un fait de marché.

## 6. DONCIEL INDICATOR LAB

- Éditeur (numéros de ligne), test instantané sur 300 bougies du TF courant, erreurs litérales affichées.
- Exécution dans un **Web Worker** créé depuis un Blob : `fetch/XHR/WebSocket/EventSource/importScripts/Worker/navigator/location` supprimés avant exécution ; aucune donnée d'authentification ne transite (seulement bougies + params) ; terminé par `terminate()` après 3 s ; limites 20 000 bougies / 8 séries / 5 000 signaux ; validation finale côté thread principal (couleurs whitelist, valeurs finies, longueurs bornées).
- Un indicateur personnalisé **ne peut jamais** exécuter un ordre ni accéder aux tokens Deriv (le runtime ne lui transmet rien et il n'y a pas de fonction d'ordre exposée).
- Persistance Neon (`CustomIndicator`, version incrémentée à chaque sauvegarde), export/import JSON, historique local des 10 dernières versions (localStorage).

## 7. Persistance (Neon, scoping utilisateur strict)

| Modèle | Contenu |
|---|---|
| `ChartWorkspace` | nom (unique par utilisateur), symbole, TF, type, indicateurs (JSON), dessins par symbole (JSON), préférences panneaux |
| `CustomIndicator` | nom (unique par utilisateur), code (≤ 32 Ko), version |
| `ChartAlert` | nom, symbole, TF, condition (JSON), actif, historique de déclenchement (50 derniers) |

Toutes les mutations passent par `getAuthUser()` + `demoReadonlyGuard` + limites (20 workspaces, 25 indicateurs, 30 alertes, tailles de payload bornées).

## 8. Performance — choix d'ingénierie

- Charte **jamais recréée** au changement d'instrument/TF/type (seules les séries le sont) ; `autoSize` + ResizeObserver pour l'overlay.
- `series.update()` par tick (pas de `setData` complet), throttlage des recalculs d'indicateurs.
- Cache mémoire global des segments historiques (`globalThis`) — les segments déjà téléchargés ne sont jamais re-demandés.
- Calculs purs dans `lib/chart` testables hors UI (31 tests), calculs lourds utilisateur dans un Worker.
- **Benchmarks à compléter en production** : dataset 1000+ bougies × 6+ indicateurs, FPS de scroll/zoom, mémoire. Les cibles (60 FPS quand le matériel le permet, latence tick→pixel minimale) n'ont pas encore été mesurées sur un appareil réel — à documenter après déploiement (voir RAPPORT-LIVRAISON.md, limites connues).

## 9. Responsive

- Desktop : workspace complet (toolbar + charte + watchlist 240 px + panneau inférieur repliable).
- Mobile/tablette : watchlist en drawer overlay (bouton flottant), toolbar à défilement horizontal, hauteur de charte minimale garantie (280 px), alertes/indicateurs accessibles via le panneau inférieur.
- Plein écran : overlay `fixed inset-0` + raccourci Échap.

## 10. Multi-chart (prévu)

L'architecture est prête (charte isolée dans `ChartCanvas`, état par instance) mais l'UI 2×/4× n'est **pas implémentée** — à activer après stabilisation du mono-chart, conformément au plan.
