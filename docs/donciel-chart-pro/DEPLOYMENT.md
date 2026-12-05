# DONCIEL CHART PRO — Déploiement & retour arrière

## 1. État actuel

- Branche `feature/donciel-chart-pro` (commits détaillés, messages par phase).
- Branche de restauration `backup/main-pre-chart-pro` + tag `backup-pre-chart-pro` (état d'origine de `main` avant tout changement).
- Base Neon : 3 tables **ajoutées** (`ChartWorkspace`, `CustomIndicator`, `ChartAlert`) — ajout non destructif, vérifié. Tables pré-existantes intactes (`User`, `Trade`, `Note`, `Alert`, `BrokerAccount`, `Analysis`, `WatchlistItem`…).
- **Aucun déploiement en production n'a été effectué** — en attente de votre autorisation explicite.

## 2. Dépendances ajoutées

**Aucune nouvelle dépendance npm.** Tout est construit avec l'existant : `lightweight-charts ^5.3.0` (déjà présent), Tailwind/shadcn, zustand, `ws` (tests uniquement). → aucun impact sur le lockfile de production.

## 3. Déployer (après votre validation)

```bash
# 1. Fusionner la branche dans main (ou ouvrir une PR depuis GitHub)
git checkout main
git merge --no-ff feature/donciel-chart-pro
git push origin main

# 2. Vercel redéploie automatiquement.
#    Le build exécute : prisma generate && prisma db push --skip-generate --accept-data-loss && next build
#    → le schéma déjà poussé manuellement correspond : aucune modification de base au déploiement.
```

Vérifications post-déploiement (5 minutes) :

1. Journal, Dashboard/Stats, Money Management, Coach IA, Playbooks s'ouvrent normalement.
2. La sidebar montre DONCIEL CHART ; « Analyse de Marché » et « Comptes & Marchés » sont absents.
3. Ouvrir DONCIEL CHART → bougies chargées (WebSocket Deriv fonctionnel depuis Vercel) → naviguer vers la gauche → pagination sans saut de viewport → bouton « Retour au live ».
4. Ajouter 2-3 indicateurs, dessiner une ligne de tendance, **Enregistrer le workspace**, recharger la page, charger le workspace → tout est restauré.
5. Créer un indicateur dans le LAB (bouton Tester puis Enregistrer), l'ajouter depuis « Indicateurs ».
6. Créer une alerte « Prix ≥ niveau » et vérifier le déclenchement + l'historique.

## 4. Retour arrière (rollback)

### Option A — git (recommandé, < 2 min)

```bash
git checkout main
git reset --hard backup-pre-chart-pro   # retour à l'état d'origine exact
git push --force-with-lease origin main
```
Vercel redéploie l'ancienne version. Les 3 nouvelles tables restent en base : **inoffensives** (aucun code ne les lit), aucune donnée utilisateur perdue.

### Option B — seulement l'onglet

Dans `src/components/layout/main-app.tsx` : retirer l'entrée `{ id: "chart", … }` de `navItems` et le `case "chart"` de `renderTab` — l'onglet disparaît sans supprimer le code ni les données.

### Option C — nettoyer la base (optionnel, plus tard)

Si vous souhaitez supprimer les 3 tables après un éventuel rollback :
```sql
DROP TABLE IF EXISTS "ChartWorkspace", "CustomIndicator", "ChartAlert" CASCADE;
```
et retirer les modèles correspondants de `prisma/schema.prisma`. **Ne pas** supprimer `BrokerAccount` / `Analysis` sans décision explicite (données utilisateurs existantes).

## 5. Limitations connues (transparence)

1. **Benchmarks de performance réels non mesurés** : la sandbox de développement ne peut pas joindre `ws.derivws.com` (HTTP 520 au bord réseau). Le protocole Deriv est validé par un serveur factice conforme (13/13) et le flux fonctionne sur l'app déployée actuelle ; les mesures FPS/mémoire/latence sont à relever après déploiement.
2. **Alertes actives tant que l'application est ouverte** (évaluation client). Un orchestrateur serveur (cron/worker Vercel) est nécessaire pour des alertes hors-ligne — prévu, non implémenté.
3. **Chandeliers creux (hollow)** : marqués « prévu » dans le sélecteur (non trahis en faux boutons).
4. **TF 1 seconde** : non proposé — Deriv ne fournit pas de bougies fiables à la seconde (les symboles « 1s » de Deriv sont des ticks, pas des bougies OHLC vérifiables).
5. **1w / 1mo** : agrégés depuis les bougies 1d (Deriv n'expose pas ces granularités) — frontières calendaires correctes, volumes cumulés.
6. **Actifs « TradingView »** : listés (fallback existant) mais **sans flux de prix** (TradingView est un service payant) — la charte reste sur les données Deriv ; la mention est affichée dans la watchlist.
7. **Historique** : profondeur limitée par la rétention du fournisseur (typiquement plusieurs années en 1h) — les périodes indisponibles ne sont jamais simulées.
8. **Multi-chart 2×/4×** : architecture prête, UI non implémentée (plané).
9. **Historique des versions du LAB** : local au navigateur (les versions sont comptées en base, les snapshots anciens sont conservés localement).
