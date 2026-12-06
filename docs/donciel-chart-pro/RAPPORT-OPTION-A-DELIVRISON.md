# Rapport de livraison — Option A : flux Deriv depuis le navigateur

> Branche `feature/donciel-chart-pro` · commit `c8bd506` · **poussé sur GitHub, déployé en Preview Vercel — main et production intacts**

## 1. Statut de déploiement

- **Commit** : `c8bd506` — `feat(chart): option A — flux de marché Deriv en direct depuis le navigateur`
- **Push** : effectif sur `origin/feature/donciel-chart-pro` (PR #23 mise à jour automatiquement)
- **Vercel** : statut `success` sur le commit — Preview déployé :
  **https://donciel-trading-git-feature-9f45ef-doncielkabwe-1587s-projects.vercel.app**
  (protection SSO Vercel active : se connecter avec le compte Vercel du projet pour tester)
- **main** : inchangée ; **aucune fusion** ; **aucune variable d'environnement requise** — le mode par défaut `auto` active le flux navigateur sans configuration.

## 2. Ce qui a été livré

| Fichier | Nature |
|---|---|
| `src/lib/chart/derivWs.ts` | **Nouveau** — client WS navigateur singleton : corrélation `req_id`, file d'envoi throttlée (~170 req/min < plafond Deriv), souscriptions ticks multiplexées avec désabonnement individuel, reconnexion backoff 1 s → 30 s, resouscription à la reprise, écouteur `visibilitychange` (veille mobile) |
| `src/lib/chart/browserFeed.ts` | **Nouveau** — `BrowserDerivFeed` sous-classe de `DataFeed` : seules `fetchPage` (WS au lieu de REST) et `connectLive` (ticks WS au lieu de SSE) sont substituées ; cache, fusion, agrégation 1w/1mo, pagination et bougies temps réel réutilisées à l'identique ; recharge d'une page récente après chaque coupure |
| `src/lib/chart/feedFactory.ts` | **Nouveau** — `createFeed()` : `NEXT_PUBLIC_DERIV_FEED` = `browser` / `server` / `auto` (défaut `auto` : sonde WS garde 10 s puis repli transparent routes serveur) |
| `src/lib/chart/feed.ts` | Membres `private` → `protected` (additif) + **correction d'un bug moteur** : un tick antérieur laissait une `liveCandle` fantôme « clôturée » au tick suivant — garde précoce ajoutée (bénéficie aussi au chemin SSE historique) |
| `src/components/chart/chart-canvas.tsx` | Point de branchement unique : `createFeed()` avec garde d'annulation (changements rapides de symbole/TF) |
| `src/components/chart/watchlist-panel.tsx` | Cotations via le WS partagé ; repli SSE serveur si WS indisponible |
| `src/components/chart/indicator-lab.tsx` | Données de test via WS partagé ; repli REST historique |
| `scripts/tests/test_browser_feed.ts` | **Nouveau** — 28 vérifications (client WS, feed, fabrique) |
| `.env.example` | Documentation des 2 nouvelles variables publiques |

## 3. Vérifications exécutées

| Suite | Résultat |
|---|---|
| `test_browser_feed.ts` (nouvelle) | **28/28** ✓ |
| `test_chart_libs.ts` (non-régression) | **31/31** ✓ |
| `test_lab_sandbox.ts` (non-régression) | **13/13** ✓ |
| `test_deriv_client.ts` (non-régression, harnais) | **13/13** ✓ |
| `next build` (production, Turbopack) | ✓ compilé, 47/47 pages |
| Déploiement Vercel (commit `c8bd506`) | ✓ `success` |

L'erreur ESLint `set-state-in-effect` sur `watchlist-panel.tsx:57` est **préexistante** (vérifiée sur le HEAD avant changements ; causée par la montée de version du plugin `react-hooks` lors de la réinstallation) — hors périmètre, aucun blocage du build.

## 4. Guide de test (votre campagne sur le Preview)

1. Ouvrir l'URL Preview **connecté à votre compte Vercel** (protection SSO).
2. **Charte** : sélectionner XAUUSD en 15 M → au moins 1 000 bougies doivent se charger (chargé par votre navigateur, plus par Vercel) ; la bougie courante bouge en continu ; les ticks font vivre le prix d'en-tête et la watchlist.
3. **Unités de temps** : basculer 1 M → 5 M → 15 M → 1 H → 1 D sans erreur ; bougie courante mise à jour en place.
4. **Historique** : défiler vers le passé — pages successives sans trou ni doublon.
5. **Alertes** : créer une alerte prix au-dessus/en dessous proche du cours → déclenchement à l'écran + historique de déclenchement ; vérifier le réarmement après retour sous le seuil puis un second déclenchement.
6. **LAB** : « Tester » sur un indicateur personnalisé (300 bougies via WS).
7. **Réseau** : couper le Wi-Fi 10 s puis rétablir → reconnexion automatique, historique comblé, flux repris (backoff + recharge).
8. **Mobile** : même parcours au téléphone ; remettre l'onglet au premier plan après veille → reprise automatique.

En mode `auto`, si le WS navigateur était bloqué (extension/pare-feu), la charte retombe automatiquement sur les routes serveur (comportement actuel), sans erreur bloquante.

## 5. Limites connues (conservées volontairement)

- **Token Deriv** : toujours non requis pour le flux de marché ; il ne deviendra nécessaire qu'à la connexion d'un compte utilisateur (`BrokerAccount`, chiffré côté serveur) — conforme au plan validé.
- **Onglets hors charte** (Journal, marché…) : consomment toujours les routes serveur, donc toujours concernés par le blocage 520 serveur → leur état est inchangé (périmètre du plan, section 2.3).
- **`app_id` 1089** partagé : fonctionne ; créer une app dédiée `api.deriv.com` + `NEXT_PUBLIC_DERIV_APP_ID` reste recommandé pour le débit.
- **1w/1mo** : agrégés depuis des bougies 1d via le WS (mécanique inchangée).

## 6. Prochaine étape

Votre campagne de test sur le Preview. Si tout est conforme : fusion `main` + production **sur votre autorisation distincte** (jamais exécutée de notre côté).
