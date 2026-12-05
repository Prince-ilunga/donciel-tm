# DONCIEL INDICATOR LAB — Documentation du SDK

> Version 1.0 — le SDK est exécuté dans un Web Worker isolé : **sans réseau, sans DOM, sans accès aux identifiants**, terminé après 3 s.

## 1. Structure d'un indicateur

```js
// 1. Déclaration (optionnelle) — name ≤ 60 caractères, overlay = trace sur le prix
indicator({ name: "DONCIEL TREND PRO", overlay: true });

// 2. Données disponibles (tableaux alignés sur les bougies, index 0 = plus ancienne)
// open, high, low, close, volume, time

// 3. Calculs
const fast = EMA(close, 9);
const slow = EMA(close, 21);

// 4. Traçage (max 8 séries)
plot(fast, { title: "EMA rapide", color: "#16A34A" });
plot(slow, { title: "EMA lente", color: "#DC2626" });

// 5. Signaux (max 5 000 marqueurs) — tableau de booléens aligné sur les bougies
signal(Crossover(fast, slow), { text: "Cross up", direction: "up" });
signal(Crossunder(fast, slow), { text: "Cross down", direction: "down" });
```

## 2. API complète

| Fonction | Signature | Description |
|---|---|---|
| `indicator(meta)` | `{ name?: string, overlay?: boolean }` | Nom + mode de rendu (overlay sur le prix, sinon panneau séparé) |
| `plot(data, opts)` | `opts: { title?, color?, type?: 'line' \| 'histogram' \| 'baseline', base?, lineWidth? (1-4) }` | Ajoute une série tracée. `data` : tableau aligné (valeurs numériques ou `null` pour le warmup) |
| `signal(data, opts)` | `opts: { text?, direction?: 'up' \| 'down' }` | `data` : tableau de booléens — un marqueur est posé sur chaque bougie vraie |
| `SMA(v, n)` | → tableau | Moyenne mobile simple |
| `EMA(v, n)` | → tableau | Moyenne exponentielle (amorce = SMA des n premières) |
| `WMA(v, n)` | → tableau | Moyenne pondérée 1..n |
| `RSI(v, n)` | → tableau | RSI de Wilder (0-100) |
| `MACD(v, f, s, sig)` | → `{ macd, signal }` | Les deux lignes |
| `ATR(candles, n)` | → tableau | True Range moyen (lissage de Wilder) |
| `Highest(v, n)` / `Lowest(v, n)` | → tableau | Extrêmes glissants |
| `Stdev(v, n)` | → tableau | Écart-type glissant |
| `Crossover(a, b)` / `Crossunder(a, b)` | → booléens | Vrai à la bougie où `a` traverse `b` |

**Entrées** : `open`, `high`, `low`, `close`, `volume` (0 si absent), `time` (epoch secondes).
**Paramètres personnalisés** : accessibles via `params` (les paramètres saisis depuis la charte pour cette instance).

## 3. Exemples

### A. Momentum (panneau séparé, histogramme)

```js
indicator({ name: "MON MOMENTUM", overlay: false });

const ema10 = EMA(close, 10);
const mom = close.map((c, i) => (ema10[i] !== null ? ((c - ema10[i]) / ema10[i]) * 100 : null));

plot(mom, { title: "Momentum %", color: "#8B5CF6", type: "histogram", base: 0 });
```

### B. Canal donchien avec cassures

```js
indicator({ name: "DONCHIEN PRO", overlay: true });

const haut = Highest(high, 20);
const bas = Lowest(low, 20);

plot(haut, { title: "Canal haut", color: "#DC2626" });
plot(bas, { title: "Canal bas", color: "#16A34A" });

const casseHaut = close.map((c, i) => i > 0 && c > haut[i - 1]);
const casseBas = close.map((c, i) => i > 0 && c < bas[i - 1]);

signal(casseHaut, { text: "Breach up", direction: "up" });
signal(casseBas, { text: "Breach down", direction: "down" });
```

### C. RSI lissé avec zones

```js
indicator({ name: "RSI LISSE", overlay: false });

const r = RSI(close, 14);
const lisse = SMA(r, 5);

plot(r, { title: "RSI", color: "#94A3B8", lineWidth: 1 });
plot(lisse, { title: "RSI lissé", color: "#F59E0B", lineWidth: 2 });

signal(lisse.map((v) => v !== null && v < 30), { text: "Surbas", direction: "up" });
signal(lisse.map((v) => v !== null && v > 70), { text: "Surhaut", direction: "down" });
```

## 4. Sécurité — ce qu'un indicateur NE peut PAS faire

- Aucun réseau : `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts` sont supprimés du worker.
- Aucun DOM, aucun `localStorage`, aucun accès aux cookies ni au compte Deriv.
- Aucune fonction d'ordre n'existe dans le runtime : un indicateur ne peut **jamais** exécuter un trade.
- Timeout 3 s (worker terminé), 20 000 bougies max, 8 séries max, 5 000 signaux max, code ≤ 100 000 caractères.
- Toutes les sorties sont revalidées côté application (valeurs finies, couleurs whitelistées, longueurs bornées) avant rendu.

## 5. Import / export

- **Format** : `donciel-indicator-<slug>.json`
```json
{
  "version": 1,
  "product": "DONCIEL INDICATOR LAB",
  "indicator": { "name": "MON INDICATEUR", "code": "…source…" }
}
```
- **Import** : le fichier est validé (nom ≤ 60, code ≤ 32 Ko) puis **non enregistré tant que vous ne cliquez pas sur Enregistrer** — aucune exécution automatique de code à l'import.
- **Conversion Pine Script** : non promise. Les constructions courantes (moyennes, oscillateurs, croissements) se réécrivent avec le SDK ; les fonctions propres à TradingView (`request.security`, stratégies, alertes natives) n'ont pas d'équivalent.

## 6. Versionnage

- Chaque sauvegarde incrémente `version` en base (Neon) — la liste affiche `vN`.
- Historique local : les 10 dernières sauvegardes par nom (localStorage) sont restaurables depuis le bouton « historique » du LAB.
