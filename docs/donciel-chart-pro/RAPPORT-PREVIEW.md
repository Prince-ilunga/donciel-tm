# DONCIEL CHART PRO — Déploiement Vercel Preview : rapport d'exécution

> Branche `feature/donciel-chart-pro` (commit `4adc6bc`) · PR [#23](https://github.com/Prince-ilunga/donciel-tm/pull/23) · 2026-12-05
> **Conformité aux conditions** : aucune fusion dans `main` ✓ · aucune table ni donnée supprimée ✓ · aucune fonctionnalité existante modifiée ✓

## 🔗 URL Preview (à ouvrir dans votre navigateur)

**https://donciel-trading-git-feature-9f45ef-doncielkabwe-1587s-projects.vercel.app**

- Le déploiement Preview a été **créé automatiquement par l'intégration Vercel-GitHub** lors du push de la branche (statut GitHub « Vercel | success » rattaché au commit `4adc6bc`, PR #23 créée pour la revue).
- Le slug de branche est tronqué par Vercel (`feature-9f45ef`) — d'où l'URL ci-dessus.
- **Note d'accès** : le déploiement est protégé par « Vercel Authentication » (SSO Vercel). En tant que propriétaire, il s'ouvre normalement dans votre navigateur. Mes tests automatisés nécessitent soit un jeton « Protection Bypass for Automation » (Dashboard → Settings → Deployment Protection), soit la désactivation temporaire de cette protection.

## ✅ Ce qui est vérifié

| Vérification | Résultat |
|---|---|
| Déploiement Preview créé et réussi | ✓ statut `success` sur le commit `4adc6bc` (check-run « Vercel Preview Comments ») |
| **Intégrité de la base Neon partagée** après le `db push` du build | ✓ `prisma migrate diff` = **migration vide** ; toutes les données intactes : User 3, Trade 10, Note 21, Alert 12, WatchlistItem 5, Playbook 0, BrokerAccount 0, Analysis 0 + les 3 nouvelles tables CHART PRO (ChartAlert 3, ChartWorkspace 1, CustomIndicator 1) |
| `main` non fusionnée | ✓ `main` toujours à `05b9055` |
| PR de revue prête | ✓ [PR #23](https://github.com/Prince-ilunga/donciel-tm/pull/23) — à fusionner uniquement après votre autorisation distincte |
| Chaîne applicative de la charte (validée en sandbox sur serveur Deriv conforme) | ✓ cf. rapport de validation technique (8/8, 31/31 · 13/13 · 13/13 · 10/10) |

## 🔴 Connexion Deriv depuis Vercel : test exécuté — échec 520 (cause extérieure au projet)

Vous demandiez de « vérifier la connexion réelle aux serveurs Deriv depuis Vercel ». Le test est **fait et concluant — négativement**, avec une analyse racine :

| Chemin testé | Résultat |
|---|---|
| Production Vercel (`main`, route `/api/broker/quotes` — SSE réel) | `event: error` → **« Unexpected server response: 520 »** |
| Production Vercel (`main`, `/api/broker/candles`) | 0 bougie |
| WebSocket Node (client `ws`), depuis la sandbox | 520 |
| Upgrade WebSocket curl + en-têtes navigateur (Origin, User-Agent), depuis la sandbox | 520 |
| GET HTTPS simple avec empreinte TLS navigateur | 520 |
| Domaines alternatifs (`ws.deriv.com`, `ws-api.deriv.com`, …) | inexistants (NXDOMAIN) |

**Constat** : Cloudflare en amont de `ws.derivws.com` renvoie **520 à tout client depuis un egress datacenter** — cela inclut les fonctions serverless Vercel **et** la sandbox de développement, indépendamment du protocole, des en-têtes ou de l'empreinte TLS. **Ce blocage préexiste au projet CHART PRO** : la production actuelle (`main`) subit exactement la même erreur sur ses routes broker. Le code CHART PRO n'introduit aucune régression ici (le DerivClient a été validé contre un serveur Deriv conforme : protocole, pagination 8 000 bougies, ticks, reconnexion).

**Deux voies de résolution (toutes deux nécessitent votre décision, elles touchent l'architecture) :**
1. **Connexion Deriv côté navigateur** (recommandé) : c'est le modèle officiel de Deriv pour les chartes web (charts.deriv.com l'utilise) — le navigateur de l'utilisateur sort d'une IP résidentielle qui passe Cloudflare. Concrètement : le DataFeed se connecte en WSS directement depuis le client, les routes API conservent auth/scoping/persistance. Chantier ciblé (~1 jour) à valider séparément.
2. **Proxy WSS avec egress autorisé** (ip résidentielle/proxy tiers) entre les fonctions Vercel et Deriv — plus simple mais ajoute une dépendance et une latence.

Tant que ce point n'est pas tranché, les **données de marché réelles** (cotations, chandeliers, alertes à évaluer sur prix live) ne peuvent pas fonctionner depuis l'environnement Vercel — ni pour `main`, ni pour le preview. Tout le reste (journal, coach IA, statistiques, money management, LAB sur données locales, workspaces, dessins) est fonctionnel.

## ⏸️ Campagne de tests sur le preview : préparée, en attente d'un des deux déblocages

Le script complet est prêt : `scripts/test_preview_campaign.sh` (auth validation, bougies/TF/historique, SSE, alertes + `triggerHistory`, LAB CRUD, régression HTTP). Il s'exécutera dès que vous m'aurez transmis **au choix** :
- le secret « **Protection Bypass for Automation** » (Dashboard → Settings → Deployment Protection → Protection Bypass for Automation), ou
- la désactivation temporaire de « Vercel Authentication » pour les previews.

Les tests UI desktop + mobile (conditions 7) s'effectueront au même moment. En complément, **vous pouvez tester le preview vous-même dès maintenant** dans votre navigateur (SSO automatique) : la charte affichera l'état d'erreur réseau 520 tant que le blocage Deriv n'est pas résolu — c'est le comportement attendu et documenté, pas un bug de la branche.

## Conditions de votre demande — état

| # | Condition | État |
|---|---|---|
| 1 | Ne pas fusionner dans `main` | ✅ respecté (`main` inchangée) |
| 2 | Ne supprimer aucune table ni donnée | ✅ prouvé (diff vide + comptages) |
| 3 | Ne pas modifier les fonctionnalités existantes | ✅ aucun fichier hors chart/docs/tests modifié |
| 4 | Connexion Deriv réelle depuis Vercel | 🔴 **testée : 520** — préexistant sur `main`, cause Cloudflare/IP datacenter, 2 remédiations proposées |
| 5 | Cotations/chandeliers/TF/historique | ✅ validés de bout en bout côté code (serveur Deriv conforme) · ⏸ sur preview (cf. 4) |
| 6 | Alertes + réarmement | ✅ mécanique validée en sandbox (déclenchement live, anti-doublon, réarmement implémenté) · ⏸ sur preview (cf. 4) |
| 7 | Tests desktop + mobile | ✅ validés en sandbox (1280×800 + 375×812) · ⏸ sur preview (accès SSO) |
| 8 | URL Preview + rapport | ✅ URL ci-dessus + ce rapport + campagne prête à lancer |

## Prochaines étapes suggérées

1. Ouvrir l'URL preview (elle fonctionnera dans votre navigateur) — constat attendu : app saine, flux de marché en erreur 520.
2. Choisir la remédiation Deriv (connexion navigateur recommandée) → j'exécute sur autorisation distincte.
3. Me transmettre le bypass Vercel (ou désactiver la protection) → je lance immédiatement la campagne complète et je livre les captures desktop/mobile du preview.
4. Après campagne verte : votre autorisation distincte de fusion `main` + production.
