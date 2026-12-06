# Sources de marché — architecture standard multi-brokers

La charte **ne dépend d'aucun broker** : elle consomme le contrat standard
`MarketSource` (ce dossier). Deriv n'est qu'un adaptateur parmi d'autres ;
brancher un nouveau broker se fait **sans toucher au moteur de charte**.

## Le contrat (`types.ts`)

```ts
export interface MarketSource {
  readonly id: string;          // ex. 'deriv-server'
  readonly label: string;       // affiché dans la barre de statut
  probe?(timeoutMs?: number): Promise<void>;          // sonde optionnelle
  fetchCandles(symbol, granularitySec, count, end?): Promise<ChartCandle[]>;
  subscribeTicks(symbol, onTick, onState): Promise<() => void>;
  close(): void;
}
```

- `fetchCandles` : bougies brutes, granularité en **secondes**, epochs UTC
  secondes. Avec `end` → bougies **strictement antérieures** (pagination
  rétrograde). Les plafonds et mapping propres au broker restent dans la
  source (ex. Deriv : granularités autorisées, max 1 000).
- `subscribeTicks` : temps réel. `onState` signale `'live'` (flux vivant),
  `'down'` (coupure, la source se rétablit seule) et `'resumed'` (rétabli —
  le moteur recharge alors une page récente pour combler le trou).
- Un symbole catalog (`frxXAUUSD`, `R_100`…) est transmis tel quel ;
  un broker avec des symboles différents traduit **dans son adaptateur**.

## Le registre (`registry.ts`)

`buildSourceChain()` assemble la **chaîne ordonnée** des sources :

1. Le moteur sonde les sources dans l'ordre (`probe`) et retient la
   première joignable (une source sans sonde est retenue immédiatement).
2. **Bascule automatique** : si un chargement échoue réellement (erreur
   réseau/broker), la charte passe à la source suivante et retente — le
   flux temps réel est réaccroché à la nouvelle source, et l'UI est
   notifiée via `onSource`.
3. Toutes les sources en échec → erreur affichée (dernier message).

Mode forcé par variable d'environnement (compat) :
`NEXT_PUBLIC_DERIV_FEED = browser | server | auto` (défaut `auto`).
Le harnais de tests règle `server` pour rester déterministe.

## Ajouter un broker — 3 étapes

1. **Adaptateur** : créer `monBroker.ts` dans ce dossier qui implémente
   `MarketSource` (s'inspirer de `derivServer.ts` — le plus générique :
   une API REST + un flux).
2. **Enregistrement** : dans `registry.ts`, `buildSourceChain()` :
   ```ts
   const serverSources: MarketSource[] = [new DerivServerSource(), new MonBrokerSource()];
   ```
   L'ordre = priorité. Côté serveur (routage par domaines, proxy, clés) :
   ajouter la route API du broker puis la consommer dans l'adaptateur.
3. **Tests** : une fausse source (`FakeSource` dans
   `scripts/tests/test_sources.ts`) sert de modèle — vérifier la bascule
   depuis/vers le nouveau broker.

## Contenu du dossier

| Fichier | Rôle |
| --- | --- |
| `types.ts` | Contrat standard `MarketSource` + états de flux |
| `derivServer.ts` | Adaptateur Deriv via routes serveur (REST + SSE) |
| `derivBrowser.ts` | Adaptateur Deriv via WebSocket public navigateur |
| `registry.ts` | Chaîne ordonnée, sondes, bascule automatique |
