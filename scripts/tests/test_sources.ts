// Tests de la couche standard multi-brokers — sources, chaîne, bascule.
// Exécution : bun scripts/tests/test_sources.ts
import { DataFeed } from '../../src/lib/chart/feed';
import type { FeedEvents } from '../../src/lib/chart/feed';
import { SourceChain, buildSourceChain, sourceModeFromEnv } from '../../src/lib/chart/sources/registry';
import { DerivServerSource, clampDerivGranularity } from '../../src/lib/chart/sources/derivServer';
import { DerivBrowserSource } from '../../src/lib/chart/sources/derivBrowser';
import type { MarketSource, SourceTick, TickStreamState, TickUnsubscriber } from '../../src/lib/chart/sources/types';
import type { ChartCandle } from '../../src/lib/chart/types';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

interface EventsProbe { statuses: string[]; errors: string[]; sources: string[]; histories: Array<{ n: number; source: string }>; candles: ChartCandle[]; }
function mkProbe(): { probe: EventsProbe; events: FeedEvents } {
  const pr: EventsProbe = { statuses: [], errors: [], sources: [], histories: [], candles: [] };
  const events: FeedEvents = {
    onStatus: (s, err) => { pr.statuses.push(s); if (err) pr.errors.push(err); },
    onHistory: (cs, source) => { pr.histories.push({ n: cs.length, source }); },
    onCandle: (c) => { pr.candles.push(c); },
    onSource: (label) => { pr.sources.push(label); },
  };
  return { probe: pr, events };
}

// ─── Fausse source contrôlable ───────────────────────────────
class FakeSource implements MarketSource {
  readonly id: string;
  readonly label: string;
  failFetch = false;
  failCount = 0;
  probed = 0;
  probeError: Error | null = null;
  subscribed = 0;
  closed = false;
  candles: ChartCandle[] = [];
  tickHandler: ((t: SourceTick) => void) | null = null;
  stateHandler: ((s: TickStreamState) => void) | null = null;
  lastQuery: { symbol: string; granularitySec: number; count: number; end?: number } | null = null;

  constructor(id: string, label: string) { this.id = id; this.label = label; }

  async probe(_timeoutMs?: number): Promise<void> {
    this.probed++;
    if (this.probeError) throw this.probeError;
  }
  async fetchCandles(symbol: string, granularitySec: number, count: number, end?: number): Promise<ChartCandle[]> {
    this.lastQuery = { symbol, granularitySec, count, end };
    if (this.failFetch || this.failCount > 0) {
      if (this.failCount > 0) this.failCount--;
      throw new Error(`panne ${this.id}`);
    }
    return this.candles;
  }
  async subscribeTicks(
    _symbol: string,
    onTick: (t: SourceTick) => void,
    onState: (s: TickStreamState) => void
  ): Promise<TickUnsubscriber> {
    this.subscribed++;
    this.tickHandler = onTick;
    this.stateHandler = onState;
    return () => { this.tickHandler = null; this.stateHandler = null; };
  }
  close() { this.closed = true; }
}

// ─── D. SourceChain (sonde + ordre + bascule) ────────────────
async function testChain() {
  console.log('\n── D. SourceChain (sonde, ordre, bascule) ──');

  // D1 : première source dont la sonde passe
  const a1 = new FakeSource('a', 'A'); const b1 = new FakeSource('b', 'B');
  const c1 = new SourceChain([a1, b1]);
  await c1.selectFirst(100);
  check('D1 première source joignable retenue', c1.active.id === 'a' && a1.probed === 1 && b1.probed === 0);

  // D2 : sonde A en échec → B
  const a2 = new FakeSource('a', 'A'); a2.probeError = new Error('ko');
  const b2 = new FakeSource('b', 'B');
  const c2 = new SourceChain([a2, b2]);
  await c2.selectFirst(100);
  check('D2 sonde KO → source suivante', c2.active.id === 'b' && a2.probed === 1 && b2.probed === 1);

  // D3 : source sans sonde → retenue immédiatement
  const a3 = new FakeSource('a', 'A'); a3.probeError = new Error('ko');
  const b3 = new FakeSource('b', 'B');
  (b3 as unknown as { probe?: unknown }).probe = undefined; // pas de sonde
  const c3 = new SourceChain([a3, b3]);
  await c3.selectFirst(100);
  check('D3 source sans sonde retenue sans délai', c3.active.id === 'b' && b3.probed === 0);

  // D4 : toutes les sondes échouent → dernière source (l'échec réel sera annoncé)
  const a4 = new FakeSource('a', 'A'); a4.probeError = new Error('ko');
  const b4 = new FakeSource('b', 'B'); b4.probeError = new Error('ko');
  const c4 = new SourceChain([a4, b4]);
  await c4.selectFirst(100);
  check('D4 toutes sondes KO → dernière source', c4.active.id === 'b');

  // D5 : failover
  const c5 = new SourceChain([new FakeSource('a', 'A'), new FakeSource('b', 'B')]);
  check('D5a bascule possible', c5.failover() === true && c5.active.id === 'b');
  check('D5b fin de chaîne → plus de bascule', c5.failover() === false && c5.active.id === 'b');
}

// ─── E. DataFeed + bascule multi-brokers ─────────────────────
async function testFailover() {
  console.log('\n── E. DataFeed : bascule automatique de source ──');

  // E1 : première source en panne au chargement → bascule + données de la 2e
  const flaky = new FakeSource('flaky', 'Flaky'); flaky.failCount = 1;
  const stable = new FakeSource('stable', 'Stable');
  const T = 1704067200;
  stable.candles = Array.from({ length: 100 }, (_, i) => ({
    time: T + i * 900, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0,
  }));
  const { probe, events } = mkProbe();
  const feed = new DataFeed('frxSRC1', 900, events, new SourceChain([flaky, stable]));
  check('E1a source initiale annoncée', probe.sources.length === 1 && probe.sources[0] === 'Flaky');
  const initial = await feed.loadInitial(100);
  check('E1b bascule sur la source saine', feed.activeSourceId === 'stable');
  check('E1c bougies de la source de repli', initial.length === 100 && initial[0].time === T);
  check('E1d sources annoncées à l UI', probe.sources.length === 2 && probe.sources[1] === 'Stable');
  check('E1e statut prêt, sans erreur', probe.statuses.includes('ready') && !probe.statuses.includes('error'));
  check('E1f flux temps réel réaccroché à la nouvelle source', flaky.subscribed === 0 && stable.subscribed === 1);

  // E2 : tick de la source active → bougie temps réel
  stable.tickHandler?.({ price: 3.3, epochSec: T + 100 * 900 + 12 });
  await tick();
  check('E2a tick → bougie live', probe.candles.length === 1 && probe.candles[0].close === 3.3);

  // E3 : 'resumed' → rechargement de la page récente (top-up 300)
  stable.stateHandler?.('resumed');
  await tick(20);
  check('E3a top-up demandé à la source active', stable.lastQuery?.count === 300, JSON.stringify(stable.lastQuery));
  check('E3b onHistory initial re-notifié', probe.histories.length === 2 && probe.histories[1].source === 'initial');

  // E4 : 'down' → statut prêt (la source se rétablit seule), pas d'erreur
  stable.stateHandler?.('down');
  check('E4 down → prêt, sans erreur', probe.statuses[probe.statuses.length - 1] === 'ready');

  // E5 : toutes les sources en panne → erreur affichée (dernier message)
  const s1 = new FakeSource('s1', 'S1'); s1.failFetch = true;
  const s2 = new FakeSource('s2', 'S2'); s2.failFetch = true;
  const { probe: pr5, events: ev5 } = mkProbe();
  const feed5 = new DataFeed('frxSRC5', 900, ev5, new SourceChain([s1, s2]));
  await feed5.loadInitial(100);
  check('E5a statut erreur annoncé', pr5.statuses.includes('error'));
  check('E5b dernier message = dernière source testée', pr5.errors[pr5.errors.length - 1] === 'panne s2', pr5.errors.join(' | '));

  // E6 : granularité SOURCE transmise (1w agrégé depuis 1d)
  const s6 = new FakeSource('s6', 'S6');
  const feed6 = new DataFeed('frxSRC6', 604800, {}, new SourceChain([s6]));
  await feed6.loadInitial(50);
  check('E6 1w → granularité source 1d (86400)', s6.lastQuery?.granularitySec === 86400, JSON.stringify(s6.lastQuery));
  feed6.close();
  feed5.close();
  feed.close();
  check('E7 close → souscription libérée', stable.tickHandler === null && stable.closed);
  DataFeed.invalidate('frxSRC1', 900);
  DataFeed.invalidate('frxSRC5', 900);
  DataFeed.invalidate('frxSRC6', 604800);
}

// ─── F. Registre (env + adaptateurs réels) ───────────────────
async function testRegistry() {
  console.log('\n── F. Registre des sources ──');

  delete process.env.NEXT_PUBLIC_DERIV_FEED;
  check('F1 mode par défaut = auto', sourceModeFromEnv() === 'auto');
  const auto = buildSourceChain('auto');
  check('F2 auto → [navigateur, serveur]', auto.active.id === 'deriv-browser' && auto.failover() && auto.active.id === 'deriv-server');
  auto.active.close();

  const server = buildSourceChain('server');
  // Mode forcé serveur : le flux navigateur est conservé en repli —
  // si Vercel est bloqué par Deriv (520), la charte bascule sur le
  // WS direct de l'utilisateur au lieu d'afficher une charte morte.
  check(
    'F3 server → relais serveur puis repli navigateur',
    server.active.id === 'deriv-server' && server.failover() && server.active.id === 'deriv-browser'
  );
  server.active.close();

  const browser = buildSourceChain('browser');
  check('F4 browser → direct navigateur seul', browser.active.id === 'deriv-browser' && !browser.failover());

  // Adaptateurs réels : identifiants et libellés stables
  const ds = new DerivServerSource();
  const db = new DerivBrowserSource();
  check('F5 libellés non vides', ds.label.length > 0 && db.label.length > 0);

  // clamp des granularités Deriv (180 valide, 604800 → 3600)
  check('F6 clamp granularité Deriv', clampDerivGranularity(180) === 180 && clampDerivGranularity(604800) === 3600);
}

await testChain();
await testFailover();
await testRegistry();
console.log(`\n═══ Résultat : ${pass} ✓ / ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
