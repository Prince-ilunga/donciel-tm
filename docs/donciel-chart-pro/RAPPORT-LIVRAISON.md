# DONCIEL CHART PRO — Rapport de livraison (Phases 1-11)

> Branche `feature/donciel-chart-pro` · 2026-12-05 · **Aucun déploiement effectué — en attente de votre autorisation**

## 1. Ce qui a été fait

| Phase | Réalisé | Testé |
|---|---|---|
| 1. Audit & backup | Audit complet + `backup/main-pre-chart-pro` + tag `backup-pre-chart-pro` + branche de dev | ✓ |
| 2. Retrait onglets | « Analyse de Marché » et « Comptes & Marchés » retirés proprement (UI, types, API orphelines, 148 clés i18n mortes) ; tables DB conservées | ✓ visuel + tsc |
| 3. Socle données | `getCandles` étendu (pagination `end` + volume + tri défensif), route compat ascendante, 3 modèles Prisma poussés sur Neon | ✓ 13/13 (serveur Deriv factice) |
| 4. Navigation historique | Pagination cursor-based, fusion sans doublons, viewport préservé, exhaustion gérée, contrôles (zoom/fit/date/retour live) | ✓ calculs 31/31 ; UI vérifiée visuellement |
| 5. Temps réel | SSE Deriv → bougie courante par TF, rollover, `series.update()` incrémental, throttlage indicateurs 300 ms | ✓ protocole ; flux réel bloqué en sandbox (voir limites) |
| 6. Dessins | 18 outils, hit-testing, drag/poignées, undo/redo (Ctrl+Z), persistance par workspace | ✓ moteur + UI |
| 7. Indicateurs intégrés | 16 modules (SMA/EMA/WMA/VWAP/RSI/MACD/Stoch/CCI/ATR/BB/Keltner/Volume/OBV/MFI/pivots/structure) | ✓ 31/31 |
| 8. INDICATOR LAB | Éditeur, sandbox worker (sans réseau, timeout 3 s), test sur données réelles, CRUD Neon, export/import, versions | ✓ 13/13 sandbox + UI |
| 9. Alertes & workspaces | Conditions prix/RSI/EMA/MACD, réarmement, notifications navigateur, historique persisté ; workspaces CRUD + export/import | ✓ routes + guards (démo → 403) |
| 10. Responsive & perf | Drawer mobile, toolbar scrollable, fullscreen, updates incrémentaux, cache segments | ✓ visuel ; benchmarks prod à relever |
| 11. Non-régression | Journal, Coach IA, Money Management, Analytics, Calendrier, Plan, Communauté navigués : **0 erreur JS** | ✓ navigateur headless |
| 12. Déploiement | — | ⏳ votre autorisation |

## 2. Fichiers créés

```
src/lib/chart/types.ts · timeframes.ts · feed.ts · indicators.ts · drawings.ts · sdk.ts
src/components/chart/chart-tab.tsx · chart-canvas.tsx · chart-toolbar.tsx ·
watchlist-panel.tsx · chart-bottom-panel.tsx · indicator-lab.tsx · alert-dialog.tsx
src/stores/chart-store.ts
src/app/api/chart/workspaces/route.ts + [id]/route.ts
src/app/api/chart/indicators/route.ts + [id]/route.ts
src/app/api/chart/alerts/route.ts + [id]/route.ts
scripts/tests/test_chart_libs.ts · test_deriv_client.ts (serveur Deriv factice) · test_lab_sandbox.ts
docs/donciel-chart-pro/AUDIT.md · ARCHITECTURE.md · SDK.md · DEPLOYMENT.md · RAPPORT-LIVRAISON.md
docs/chart-tab-initial.png · indicator-lab.png · regression-journal.png
```

## 3. Fichiers modifiés (minimisés)

| Fichier | Changement |
|---|---|
| `src/components/layout/main-app.tsx` | retrait analysis/broker, ajout onglet chart |
| `src/stores/app-store.ts` | TabId : −broker/analysis, +chart |
| `src/lib/i18n.ts` | −148 clés mortes, +chartTab (fr/en) |
| `src/lib/broker/deriv.ts` | getCandles : param `end` (pagination), parsing volume, tri défensif |
| `src/lib/broker/types.ts` | `volume?` sur BrokerCandle |
| `src/app/api/broker/candles/route.ts` | param `end` (cursor) |
| `prisma/schema.prisma` | +ChartWorkspace, +CustomIndicator, +ChartAlert (+ relations User) |

## 4. Tests exécutés et résultats

| Suite | Résultat | Périmètre |
|---|---|---|
| Calculs des libs (timeframes, agrégation, indicateurs, structure) | **31/31 OK** | frontières 1w/1mo, OHLC Heikin, SMA vs valeur de référence, RSI ∈ [0,100], Bollinger trié, pivots sans look-ahead |
| DerivClient (serveur WebSocket Deriv factice conforme) | **13/13 OK** | payloads `end='latest'` vs epoch, parsing volume, ordre chronologique, granularité invalide |
| Sandbox INDICATOR LAB (worker réel) | **13/13 OK** | exemple SDK → 2 plots + signaux ; erreurs JS/syntaxe capturées ; `fetch` absent du sandbox ; limites (8 plots, validation numérique) |
| E2E HTTP (serveur local + Neon + démo) | 7/10 OK | 401 sans session ✓, login démo ✓, watchlist/workspaces/indicateurs/alertes GET ✓, guard readonly POST → 403 ✓, granularité 400 ✓ — candles/SSE/instruments **bloqués par le réseau sandbox** (Deriv = HTTP 520 au bord), code validé par le serveur factice |
| Build production Next | **✓** compilé, 47 pages générées | zéro erreur TS sur les nouveaux fichiers (tsc : 117 lignes de pré-existants, inchangé vs baseline) |
| Non-régression UI (navigateur headless) | **0 erreur JS** | Journal, Coach IA, Money Mgmt, Analytics, Calendrier, Plan, Communauté + DONCIEL CHART |

## 5. Problèmes rencontrés et résolus

1. Boucle de re-render observée en dev → deux causes traitées : sélecteur zustand instable (`?? []` en getSnapshot → constante stable) et garde d'exhaustion sur la pagination historique (plus de re-sollicitation du serveur quand la page ne ramène rien).
2. Souscription/désouscription des événements LWC v5 (le handler sert aussi à l'unsubscribe) — corrigé.
3. Le sandbox ne peut pas joindre `ws.derivws.com` (520) → validation du protocole Deriv par serveur factice local conforme ; le flux réel sera vérifié au déploiement (l'app actuelle utilise déjà ces chemins en production).

## 6. Ce qui reste à développer (plané, non implémenté)

- Benchmarks de performance mesurés (dataset 1000+ bougies × 6 indicateurs : FPS, mémoire, latence tick→pixel) — après déploiement.
- Chandeliers creux (hollow) — marqué « prévu » dans l'UI.
- Orchestrateur serveur d'alertes (alertes hors-ligne, cron Vercel/worker).
- Multi-chart 2×/4× (architecture prête).
- Suppression physique des tables `BrokerAccount`/`Analysis` de Neon (destructif — sur votre validation).
- Watchlist TradingView : flux de prix payant non branché.

## 7. Acceptance (section 19 de la spécification)

| Critère | État |
|---|---|
| Journal existant opérationnel | ✅ vérifié |
| DONCIEL CHART = onglet séparé | ✅ vérifié |
| Chandeliers rendus | ✅ (rendu vérifié ; données réelles à valider au déploiement) |
| Bougies historiques + scroll arrière + pagination sans reset du viewport | ✅ implémenté + testé (calculs/protocole) ; bouton retour au live ✅ |
| Zoom/scroll, TF, types de graphiques | ✅ |
| Outils de dessin + persistance | ✅ |
| Indicateurs intégrés + simultanés | ✅ |
| Indicateurs personnalisés (créer/modifier/tester/sauvegarder) | ✅ |
| Erreurs de scripts compréhensibles / exécution isolée | ✅ |
| Configurations persistées / alertes / workspaces | ✅ |
| Mobile | ✅ (base) |
| Tests de performance | ⏳ post-déploiement |
| Production build | ✅ |
