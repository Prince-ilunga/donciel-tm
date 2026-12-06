// Tests du flux navigateur — client WS, DataFeed sur source navigateur, fabrique.
// Exécution : bun scripts/tests/test_browser_feed.ts
import {
  fetchCandlesViaWs,
  getDerivWs,
  resetDerivWsForTests,
} from '../../src/lib/chart/derivWs';
import { DerivBrowserSource } from '../../src/lib/chart/sources/derivBrowser';
import { SourceChain } from '../../src/lib/chart/sources/registry';
import { DataFeed } from '../../src/lib/chart/feed';
import { createFeed } from '../../src/lib/chart/feedFactory';
import type { FeedEvents } from '../../src/lib/chart/feed';
import type { ChartCandle } from '../../src/lib/chart/types';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

// ─── Mock WebSocket contrôlable ──────────────────────────────
class FakeWebSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = FakeWebSocket.CONNECTING;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open() { this.readyState = FakeWebSocket.OPEN; this.onopen?.(); }
  send(data: string) { this.sent.push(JSON.parse(data) as Record<string, unknown>); }
  close() {
    const was = this.readyState;
    this.readyState = FakeWebSocket.CLOSED;
    if (was !== FakeWebSocket.CLOSED) this.onclose?.();
  }
  /** Simule un message serveur. */
  emit(msg: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  lastSent(): Record<string, unknown> | undefined { return this.sent[this.sent.length - 1]; }
}

/** Répond à la dernière requête envoyée (par req_id). */
function respond(sock: FakeWebSocket, response: Record<string, unknown>) {
  const last = sock.lastSent() as { req_id?: number } | undefined;
  sock.emit({ ...response, req_id: last?.req_id });
}

// ─── A. Client WS brut ───────────────────────────────────────
async function testClientCore() {
  console.log('\n── A. DerivWsClient (noyau) ──');
  resetDerivWsForTests();
  const c = getDerivWs({ throttleMs: 0, backoffMs: 20, url: 'ws://mock' });
  const sock = new FakeWebSocket();
  c.setSocketFactory(() => sock);

  // 1. Connexion
  const p = c.connect(1000);
  sock.open();
  await p;
  check('A1 connect résout à l ouverture', c.isOpen());

  // 2. Corrélation req_id
  const rp = c.request({ active_symbols: 'brief' });
  await tick();
  const sent = sock.lastSent() as Record<string, unknown>;
  check('A2a req_id envoyé', typeof sent.req_id === 'number');
  respond(sock, { active_symbols: [{ symbol: 'frxXAUUSD' }] });
  const res = (await rp) as { active_symbols: unknown[] };
  check('A2b réponse corrélée au payload', Array.isArray(res.active_symbols) && res.active_symbols.length === 1);

  // 3. Rejet sur réponse erreur
  const re = c.request({ ticks_history: 'frxBAD' });
  await tick();
  respond(sock, { error: { code: 'InvalidSymbol', message: 'symbole inconnu' } });
  let errMsg = '';
  try { await re; } catch (e) { errMsg = e instanceof Error ? e.message : String(e); }
  check('A3 erreur Deriv rejette la requête', errMsg.includes('symbole inconnu'), errMsg);

  // 4. fetchCandlesViaWs : mapping + plafond count + passage de end
  const rc = fetchCandlesViaWs('frxTEST', 900, 5000, 1700000000);
  await tick();
  const csent = sock.lastSent() as { ticks_history: string; style: string; granularity: number; count: number; end: unknown };
  check('A4a payload ticks_history candles', csent.ticks_history === 'frxTEST' && csent.style === 'candles'
    && csent.granularity === 900 && csent.count === 1000 && csent.end === 1700000000, JSON.stringify(csent));
  respond(sock, { candles: [
    { epoch: '1700000000', open: '1', high: '2', low: '0.5', close: '1.5' },
    { epoch: 1700000900, open: '1.5', high: '2.5', low: '1.2', close: '2.1' },
  ] });
  const candles = await rc;
  check('A4b mapping numérique OHLC', candles.length === 2 && candles[0].time === 1700000000
    && candles[0].open === 1 && candles[1].close === 2.1 && candles[1].high === 2.5);

  // 5. Multiplexage ticks : deux handlers, désabonnement individuel
  const got1: string[] = [];
  const got2: string[] = [];
  const p1 = c.subscribeTicks('frxTICK', (t) => got1.push(String(t.quote)));
  await tick();
  respond(sock, { msg_type: 'tick', subscription: { id: 'sub-1' }, tick: { symbol: 'frxTICK', quote: 1, epoch: 1 } });
  const u1 = await p1;
  const p2 = c.subscribeTicks('frxTICK', (t) => got2.push(String(t.quote)));
  await tick();
  respond(sock, { msg_type: 'tick', subscription: { id: 'sub-1' }, tick: { symbol: 'frxTICK', quote: 1, epoch: 1 } });
  const u2 = await p2;
  check('A5a deux souscriptions même symbole', sock.sent.filter((s) => s.ticks === 'frxTICK' && s.subscribe === 1).length === 2);
  sock.emit({ msg_type: 'tick', tick: { symbol: 'frxTICK', quote: 42.5, epoch: 1704067200 } });
  check('A5b tick routé aux deux handlers', got1[got1.length - 1] === '42.5' && got2[got2.length - 1] === '42.5');
  u1();
  sock.emit({ msg_type: 'tick', tick: { symbol: 'frxTICK', quote: 43, epoch: 1704067201 } });
  check('A5c désabonnement individuel', got1.length === 3 && got2.length === 3, `got1=${got1.length} got2=${got2.length}`);
  u2();
  await tick();
  check('A5d forget envoyé au dernier désabonnement', sock.sent.some((x) => x.forget === 'sub-1'));

  // 6. Reconnexion : close → backoff → nouveau socket → resouscription + callbacks
  let reconnects = 0;
  const unRe = c.onReconnect(() => { reconnects++; });
  const p3 = c.subscribeTicks('frxTICK', () => { /* handler de reconnexion */ });
  await tick();
  respond(sock, { msg_type: 'tick', subscription: { id: 'sub-1' }, tick: { symbol: 'frxTICK', quote: 1, epoch: 1 } });
  const u3 = await p3;
  const sock2 = new FakeWebSocket();
  let factoryCalls = 0;
  c.setSocketFactory(() => { factoryCalls++; return sock2; });
  sock.close();
  await tick(60);
  sock2.open();
  await tick(10);
  const resub = sock2.sent.find((x) => x.ticks === 'frxTICK' && x.subscribe === 1);
  check('A6a reconnexion et resouscription', factoryCalls === 1 && resub !== undefined && reconnects === 1,
    `calls=${factoryCalls} reconnects=${reconnects}`);
  unRe();

  // 7. Fermeture définitive
  c.dispose();
  sock2.close();
  await tick(10);
  check('A7 dispose : aucune reconnexion', factoryCalls === 1);
}

// ─── B. DataFeed sur source navigateur ───────────────────────
interface EventsProbe { statuses: string[]; histories: Array<{ n: number; source: string }>; candles: ChartCandle[]; }
function mkProbe(): { probe: EventsProbe; events: FeedEvents } {
  const pr: EventsProbe = { statuses: [], histories: [], candles: [] };
  const events: FeedEvents = {
    onStatus: (s) => { pr.statuses.push(s); },
    onHistory: (cs, source) => { pr.histories.push({ n: cs.length, source }); },
    onCandle: (c) => { pr.candles.push(c); },
  };
  return { probe: pr, events };
}

async function testBrowserFeed() {
  console.log('\n── B. DataFeed + DerivBrowserSource ──');
  resetDerivWsForTests();
  const sock = new FakeWebSocket();
  const ws = getDerivWs({ throttleMs: 0, backoffMs: 20, url: 'ws://mock' });
  ws.setSocketFactory(() => sock);
  const cp = ws.connect(1000);
  sock.open();
  await cp;

  const T = 1704067200;

  // 8. loadInitial via WS
  const { probe, events } = mkProbe();
  const feed = new DataFeed('frxTESTB', 900, events, new SourceChain([new DerivBrowserSource()]));
  check('B8-0 source active = deriv-browser', feed.activeSourceId === 'deriv-browser');
  const rp = feed.loadInitial(100);
  await tick();
  const sent = sock.lastSent() as { ticks_history: string; style: string; granularity: number; count: number };
  check('B8a chargement initial par WS (candles, granularité TF)', sent.ticks_history === 'frxTESTB' && sent.style === 'candles' && sent.granularity === 900 && sent.count === 100, JSON.stringify(sent));
  respond(sock, { candles: Array.from({ length: 100 }, (_, i) => ({
    epoch: T + i * 900, open: '1', high: '2', low: '0.5', close: '1.5',
  })) });
  const initial = await rp;
  check('B8b 100 bougies chargées et mises en cache', initial.length === 100);
  check('B8c onHistory initial notifié', probe.histories.length === 1 && probe.histories[0].source === 'initial');

  // 9. Souscription live déclenchée par loadInitial + réponse d'abonnement
  await tick();
  check('B9 souscription ticks après chargement', sock.sent.some((s) => s.ticks === 'frxTESTB' && s.subscribe === 1));
  respond(sock, { msg_type: 'tick', subscription: { id: 'sub-B' }, tick: { symbol: 'frxTESTB', quote: 1.5, epoch: T } });

  // 10. Tick temps réel → bougie construite (bucket 15m)
  await tick();
  sock.emit({ msg_type: 'tick', tick: { symbol: 'frxTESTB', quote: 3.3, epoch: T + 100 * 900 + 12 } });
  check('B10a tick → nouvelle bougie temps réel', probe.candles.length === 1 && probe.candles[0].close === 3.3);
  sock.emit({ msg_type: 'tick', tick: { symbol: 'frxTESTB', quote: 0.4, epoch: T + 100 * 900 + 30 } });
  const lc = probe.candles[probe.candles.length - 1];
  check('B10b tick suivant met à jour high/low/close', lc.low === 0.4 && lc.high === 3.3 && lc.close === 0.4 && lc.time === T + 100 * 900);

  // 11. Pagination loadOlder : end = plus vieux - granularité
  const ro = feed.loadOlder();
  await tick();
  const osent = sock.lastSent() as { ticks_history: string; end: number; count: number };
  check('B11a curseur end rétrograde', osent.end === T - 900 && osent.count === 1000, JSON.stringify(osent));
  respond(sock, { candles: Array.from({ length: 500 }, (_, i) => ({
    epoch: T - (500 - i) * 900, open: '1', high: '2', low: '0.5', close: '1.5',
  })) });
  const older = await ro;
  check('B11b fusion sans doublon (600 historique + 1 live)', older.length === 601 && older[0].time === T - 500 * 900);
  check('B11c onHistory older notifié', probe.histories.some((h) => h.source === 'older' && h.n === 601));

  // 12. Fin d'historique (réponse vide) → exhausted sans notification
  const ro2 = feed.loadOlder();
  await tick();
  respond(sock, { candles: [] });
  const empty = await ro2;
  check('B12 exhausted sur page vide', empty.length === 601 && feed.isExhausted() && probe.histories.length === 2);

  // 13. close : désabonnement (forget) et arrêt des ticks
  feed.close();
  await tick();
  check('B13a close → forget du flux ticks', sock.sent.some((s) => s.forget === 'sub-B'));
  const candlesBefore = probe.candles.length;
  sock.emit({ msg_type: 'tick', tick: { symbol: 'frxTESTB', quote: 9, epoch: T + 200 * 900 } });
  check('B13b plus de tick traité après close', probe.candles.length === candlesBefore);
  DataFeed.invalidate('frxTESTB', 900);
}

// ─── C. Fabrique createFeed ──────────────────────────────────
async function testFactory() {
  console.log('\n── C. createFeed (modes + repli auto) ──');
  resetDerivWsForTests();

  process.env.NEXT_PUBLIC_DERIV_FEED = 'browser';
  let f = await createFeed('frxF1', 3600, {});
  check('C1 mode browser → source navigateur', f.activeSourceId === 'deriv-browser');
  f.close();

  process.env.NEXT_PUBLIC_DERIV_FEED = 'server';
  f = await createFeed('frxF2', 3600, {});
  check('C2 mode server → source serveur', f.activeSourceId === 'deriv-server');
  f.close();

  // auto : WS mock opérationnel → navigateur
  const sock = new FakeWebSocket();
  const ws = getDerivWs({ throttleMs: 0, backoffMs: 20, url: 'ws://mock' });
  ws.setSocketFactory(() => sock);
  process.env.NEXT_PUBLIC_DERIV_FEED = 'auto';
  const pa = createFeed('frxF3', 3600, {});
  sock.open();
  f = await pa;
  check('C3 auto + WS OK → source navigateur', f.activeSourceId === 'deriv-browser');
  f.close();

  // auto : WS qui échoue immédiatement → repli serveur
  resetDerivWsForTests();
  const ws2 = getDerivWs({ throttleMs: 0, backoffMs: 20, url: 'ws://mock' });
  ws2.setSocketFactory(() => { const s = new FakeWebSocket(); queueMicrotask(() => s.close()); return s; });
  const pf = createFeed('frxF4', 3600, {});
  f = await Promise.race([pf, tick(3000).then(() => null)]);
  check('C4 auto + WS KO → repli serveur', f !== null && f.activeSourceId === 'deriv-server');
  f?.close();
  ws2.dispose();

  delete process.env.NEXT_PUBLIC_DERIV_FEED;
}

// ─── Exécution séquentielle ──────────────────────────────────
await testClientCore();
await testBrowserFeed();
await testFactory();
console.log(`\n═══ Résultat : ${pass} ✓ / ${fail} ✗ ═══`);
process.exit(fail > 0 ? 1 : 0);
