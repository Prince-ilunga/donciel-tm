# Plan technique — Flux de marché Deriv depuis le navigateur

> DONCIEL CHART PRO · branche `feature/donciel-chart-pro` · option A retenue · **pour validation — aucun déploiement production, aucune fusion main**
> Version docx : `download/PLAN-TECHNIQUE-Deriv-navigateur.docx` (document de référence, 13 pages)

## 1. Résumé exécutif

Ce plan répond au choix de l'option A : connexion WebSocket vers Deriv **directement depuis le navigateur**, et à la demande de distinguer clairement (a) l'absence de token Deriv dans les variables Vercel et (b) le blocage réseau HTTP 520.

**Conclusion centrale : les deux problèmes sont indépendants, et seul le second explique les pannes observées.**
- Le flux de marché (ticks, chandeliers, instruments) est **public** : il ne nécessite aucun token.
- Le code actuel **ne lit aucune variable d'environnement de type token** : les jetons Deriv sont par compte utilisateur, chiffrés AES-256-GCM en base (`BrokerAccount.credentialsEncrypted` via `src/lib/broker/crypto.ts`).
- Le 520 vient de Cloudflare (Deriv) qui bloque l'**egress datacenter** (Vercel comme la sandbox), avant même toute question d'autorisation.

La solution ajoute un module client `BrowserDerivFeed` (WSS public depuis l'IP résidentielle de l'utilisateur — acceptée par Cloudflare) derrière l'interface DataFeed existante, avec repli automatique serveur. Routes API, authentification, workspaces, dessins, alertes persistées et LAB : **intégralement conservés**.

## 2. État actuel et analyse du problème

### 2.1 Architecture de flux actuelle

Toute donnée de marché transite par les fonctions serverless Vercel :
- `src/lib/broker/deriv.ts` — DerivClient serveur (WS → Deriv depuis Vercel) ; `DERIV_APP_ID` (défaut `1089`), `DERIV_WS_URL` (override harnais). **Aucune variable token.**
- `/api/broker/candles` — historique paginé (REST) ; `/api/broker/quotes` — ticks en SSE.
- `src/lib/chart/feed.ts` (DataFeed, consommé par `chart-canvas.tsx`) — `loadInitial/loadOlder` par fetch paginé (500/page, curseur `end`) + `EventSource` sur `/api/broker/quotes`.

Ce chemin est validé de bout en bout en sandbox contre un serveur Deriv conforme. Le maillon défaillant est unique : **l'ouverture du WS depuis l'egress datacenter**.

### 2.2 Distinction demandée : token manquant vs blocage 520

| Test exécuté | Réseau d'origine | Résultat | Verdict sur la cause |
|---|---|---|---|
| Route `/api/broker/quotes` (SSE) en production `main` | Vercel (datacenter) | `event: error — 520` | Reproduit hors branche : préexistant |
| Route `/api/broker/candles` en production `main` | Vercel (datacenter) | 0 bougie | Idem : indépendant du token |
| WS Node, app_id public 1089, sans token | Sandbox (datacenter) | 520 | Le token n'est pas le facteur |
| WS Node + en-têtes navigateur (Origin, User-Agent) | Sandbox (datacenter) | 520 | Pas lié aux en-têtes |
| Upgrade WS via curl, empreinte TLS navigateur | Sandbox (datacenter) | 520 | Pas lié au client TLS |
| Domaines alternatifs (`ws.deriv.com`, …) | Sandbox | NXDOMAIN | Un seul point d'entrée officiel |

**Verdict :** Cloudflare en amont de `ws.derivws.com` renvoie 520 aux IP de datacenter, quel que soit le protocole, les en-têtes ou l'empreinte du client. Les navigateurs d'utilisateurs (IP résidentielles) passent — c'est exactement le cas d'usage de l'option A, et la charte web officielle de Deriv (`charts.deriv.com`) connecte ses utilisateurs ainsi.

### 2.3 Portée

Le plan couvre le flux de marché de CHART PRO (cotations, chandeliers, TF, historique, alertes sur prix réels). Il ne couvre ni le trading, ni MT5, ni le portefeuille — qui resteront côté serveur. Les onglets hors charte ne sont pas touchés.

## 3. Objectifs et résultats attendus

- L'URL Preview, ouverte depuis un navigateur (ordinateur et téléphone), affiche des données réelles : cotations vivantes, chandeliers par TF, historique paginé, alertes déclenchées et réarmées.
- Sans dégrader l'existant : routes API intactes, persistance Neon inchangée, mode harnais (`DERIV_WS_URL`) conservé.
- Sécurité : aucun secret dans le bundle navigateur ; le flux navigateur n'utilise que des points d'entrée publics.

**Résultat mesurable** : ≥ 1 000 bougies XAUUSD en M15 chargées depuis le navigateur, ticks continus 10 min, alerte déclenchée puis réarmée sans doublon (critères chiffrés en section 11).

## 4. Conception de la solution

### 4.1 Architecture cible

Le navigateur ouvre **une seule** connexion `wss://ws.derivws.com/websockets/v3?app_id=...&l=FR` et y multiplexe : historique, bougie courante, ticks. Vercel conserve auth, autorisation, persistance (alertes, workspaces, dessins, indicateurs). Le serveur ne parle plus à Deriv que pour les fonctions qui l'exigent (comptes autorisés, trading).

### 4.2 Nouveau module `BrowserDerivFeed`

Nouveau fichier `src/lib/chart/browserFeed.ts`, même surface que la DataFeed actuelle (`loadInitial(count)`, `loadOlder()`, getter `candles`, souscription de ticks) → `chart-canvas.tsx` et le moteur d'alertes ne changent pas de logique, seulement de source.

- Messages Deriv : `ticks_history` (style candles, granularity, count ≤ 5 000, `end`) ; `subscribe: 1` pour la bougie courante et les ticks ; `active_symbols` pour les instruments.
- Pagination : curseur `end` = horodatage de la plus ancienne bougie − 1 s (mécanique éprouvée du DataFeed).
- File d'attente avec déduplication (limite ~120 req/min/connexion).
- Reconnexion à backoff exponentiel (1 s → 30 s plafonné), resouscription + recharge d'historique à la reprise ; écouteur `visibilitychange` pour la veille mobile (Safari suspend les WS en arrière-plan).

### 4.3 Commutation et repli automatique

`NEXT_PUBLIC_DERIV_FEED` = `browser` | `server` | `auto` (défaut **auto** : tentative navigateur, repli routes API existantes si le WS n'aboutit pas sous 10 s). Point de branchement unique : la fabrique `createFeed()` dans `feed.ts`. En harnais de tests, drapeau réglé sur `server` (suites automatisées inchangées).

### 4.4 Périmètre de code exact

| Fichier | Nature du changement | Risque pour l'existant |
|---|---|---|
| `src/lib/chart/browserFeed.ts` | Création — WS, pagination, file, reconnexion | Aucun (nouveau) |
| `src/lib/chart/feed.ts` | Ajout fabrique `createFeed()` ; classe actuelle conservée comme implémentation server | Faible (additif) |
| `chart-canvas.tsx` / `chart-tab.tsx` / `chart-bottom-panel.tsx` | Instanciation via `createFeed()` ; alertes et prix sur le flux du feed actif | Faible (surface identique) |
| `src/app/api/broker/*`, `src/app/api/chart/*`, `src/app/api/market/*` | **Aucune modification** | Nul |
| `db/schema.prisma`, `BrokerAccount`, `crypto.ts` | **Aucune modification** | Nul |

## 5. Gestion sécurisée du token Deriv

### 5.1 Ce que le token protège vraiment

- **Appels publics de marché** (ticks_history, ticks, ohlc, active_symbols) : app_id suffit → **totalité du flux navigateur, zéro token**.
- **Appels autorisés** (authorize, balance, portfolio, profit_table, trading) : token requis → **restent tous côté serveur**.
- Le token absent de Vercel n'est donc nécessaire ni au flux navigateur, ni à la correction du 520. Il le deviendra seulement à la connexion d'un compte Deriv utilisateur (BrokerAccount) — et, si un jour un jeton de service est ajouté pour les routes market, il devra être une variable **serveur** (jamais `NEXT_PUBLIC_*`).

### 5.2 Principes de protection

1. Séparation stricte : app_id public côté navigateur ; token secret jamais client.
2. Chiffrement au repos (déjà en place) : AES-256-GCM, déchiffrement en mémoire uniquement pendant l'appel.
3. Scopes minimaux : `read` + `trading_information` ; scope `trade` uniquement pour le trading, routes dédiées.
4. Aucun secret préfixé `NEXT_PUBLIC` ; revue de bundle en P2 (ni token, ni URL de harnais sensible).
5. Journalisation propre : aucun jeton loggé, même tronqué.

### 5.3 Recommandation : app_id dédié

Le défaut `1089` est l'app_id générique partagé (plafonds de débit globaux). Recommandé : enregistrer une application dédiée sur le portail développeur Deriv (gratuit) et la déclarer en `NEXT_PUBLIC_DERIV_APP_ID`, avec fallback `1089`.

## 6. Compatibilité comptes Deriv démo et réels

- Les données de marché sont **indépendantes du compte** : le même flux public sert un compte virtuel (VR) et un compte réel (CR). Rien à faire côté flux.
- L'état de connexion Deriv reste établi côté serveur (`authorize` avec le jeton chiffré) ; `is_virtual`, devise, loginid alimentent la distinction démo/réel existante — inchangée.
- Compte démo interne : garde anti-écriture conservée (403 sur toute écriture) — le flux navigateur ne la contourne pas.
- Comptes réels : trading exécuté côté serveur uniquement ; le navigateur ne reçoit jamais de capacité d'ordre.

## 7. Conservation des routes API, de l'authentification et des workspaces

Principe directeur : **additivité** — rien supprimé, aucun contrat de route modifié.

| Surface | Route / fichier | État après évolution |
|---|---|---|
| Historique paginé (serveur) | `/api/broker/candles` | Inchangé — devient repli du mode auto |
| Flux ticks SSE (serveur) | `/api/broker/quotes` | Inchangé — reste utilisé hors charte |
| Instruments et watchlist | `/api/broker/instruments`, `/api/broker/watchlist` | Inchangé |
| Alertes et déclenchements | `/api/chart/alerts` (+ `[id]`) | Inchangé — persistance et anti-doublon identiques |
| Workspaces et dessins | `/api/chart/workspaces` (+ `[id]`) | Inchangé |
| Indicateurs LAB | `/api/chart/indicators` (+ `[id]`) | Inchangé — évaluation sur les séries du feed |
| Authentification applicative | `/api/auth/*` | Inchangé |
| Comptes broker chiffrés | `BrokerAccount`, `crypto.ts` | Inchangé — usage strictement serveur |
| Mode harnais de tests | `DERIV_WS_URL` | Conservé — drapeau `NEXT_PUBLIC_DERIV_FEED=server` |

## 8. Alimentation des cotations, chandeliers et alertes

- **Chandeliers / historique** : `ticks_history` (style candles) avec la granularité mappée sur les unités existantes (60 s → 1 M … 86 400 s → 1 D ; `src/lib/chart/timeframes.ts` reste la source de vérité) ; pagination `end` rétrograde sans duplication ; bougie courante mise à jour en place par les messages `ohlc` souscrits.
- **Cotations** : une souscription `ticks` par symbole affiché, datés epoch UTC ; déduplication des souscriptions ; déchargement des souscriptions à l'inactivité de l'onglet.
- **Alertes / réarmement** : moteur strictement client, alimenté par les ticks du feed ; déclenchement → `triggerHistory` via la route existante ; anti-doublon tant que la condition tient ; réarmement dès que la condition redevient fausse ; second déclenchement au franchissement suivant. Rejoué sur le Preview avec des seuils proches du cours d'un instrument volatil.
- **INDICATOR LAB** : évaluation sur les séries du feed actif, aucun changement du moteur ni de la persistance ; recalcul automatique en cas de bascule de flux.

## 9. Feuille de route et jalons

| Phase | Contenu | Jalon de vérification | Durée |
|---|---|---|---|
| P1 — Socle flux | `browserFeed.ts` + `createFeed()` | Suite DataFeed verte en mode server ; smoke test navigateur local contre Deriv réel | 0,5 j |
| P2 — Intégration charte | Branchements canvas/tab/panel ; drapeau auto (garde 10 s) ; alertes sur ticks navigateur | Suites alertes + LAB vertes ; coupure WS simulée, reprise sans trou de données | 0,5 j |
| P3 — Validation Preview | Push branche, Preview, campagne complète, captures desktop + mobile, rapport | Critères section 11 tous verts sur l'URL Preview | 0,5 j |

Les suites existantes (31/31 · 13/13 · 13/13 · 10/10) doivent rester vertes à chaque jalon. **Aucune étape n'inclut de fusion main ni de déploiement production.**

## 10. Risques et mesures d'atténuation

| Risque | Probabilité | Impact | Mesure |
|---|---|---|---|
| Plafond de débit app_id 1089 en rafales de pagination | Moyenne | Chargement ralenti | File sérialisée + espacement ; app_id dédié (5.3) |
| Coupure WS prolongée (réseau, veille mobile) | Moyenne | Flux interrompu | Backoff, resouscription, recharge historique, `visibilitychange`, état d'erreur explicite |
| Extension/pare-feu client bloquant wss:// | Faible | Flux absent pour cet utilisateur | Repli serveur (mode auto) + message d'état |
| Dérive de contrat API Deriv | Faible | Panne partielle | Client aligné sur messages officiels ; validation harnais à chaque montée de version |
| Régression onglets existants | Faible | Perte de fonction | Périmètre confiné (4.4) ; suites de non-régression à chaque phase |
| Exposition de secret côté client | Faible | Fuite de jeton | Zéro token dans le flux navigateur ; revue de bundle P2 ; tokens chiffrés serveur |

## 11. Plan de validation et critères d'acceptation (phase P3)

| Condition du propriétaire | Critère mesurable sur le Preview |
|---|---|
| Connexion réelle à Deriv | WSS ouverte **depuis le navigateur** ; ≥ 1 000 bougies XAUUSD en 15 M |
| Cotations | Ticks continus 10 min ; aucun doublon de souscription |
| Chandeliers et unités de temps | Commutation 1 M / 5 M / 15 M / 1 H / 1 D sans erreur ; bougie courante mise à jour en place |
| Chargement historique | Défilement : pages successives sans trou ni duplication sur 3 000 bougies |
| Alertes et réarmement | Déclenchement au franchissement ; pas de second déclenchement tant que la condition tient ; réarmement constaté puis second déclenchement |
| Tests desktop et téléphone | Campagne complète à 1280×800 et 375×812 ; captures horodatées |
| Non-régression | Journal, Coach IA, Statistiques, Money Management sans erreur console ; suites vertes |
| Cadre de déploiement | Aucune fusion main ; aucune donnée supprimée ; diff de schéma vide ; Preview uniquement |

Si tous les critères sont verts : rapport + URL Preview transmis, et **seule votre autorisation distincte** déclenchera la fusion main et la production. En cas d'échec d'un critère : rapport isolant le point avec journaux de session.
