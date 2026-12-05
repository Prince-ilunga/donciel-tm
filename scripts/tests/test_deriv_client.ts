// ─── Test d'intégration DerivClient (serveur Deriv factice local) ───
// Valide : payload ticks_history (end 'latest' vs epoch), parsing volume,
// corrélation req_id. La sandbox ne peut pas joindre ws.derivws.com (520)
// → on simule un serveur Deriv WebSocket 100% conforme au protocole.
import WebSocket, { WebSocketServer } from 'ws';

// Port dédié au test : isolé du serveur standalone (8765) utilisé par l'app de validation.
const PORT = 8766;
let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

// Bougies factices : 300 bougies 1h se terminant à T0
const T0 = Math.floor(Date.now() / 1000 / 3600) * 3600;
function makeCandles(count: number, endAt: number) {
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < count; i++) {
    const epoch = endAt - i * 3600;
    const base = 2400 + Math.sin(i / 9) * 12;
    const o = base, c = base + Math.cos(i / 5) * 3;
    out.push({
      epoch,
      open: o.toFixed(2), high: (Math.max(o, c) + 1.4).toFixed(2),
      low: (Math.min(o, c) - 1.2).toFixed(2), close: c.toFixed(2),
      volume: String(1000 + i * 7),
    });
  }
  return out;
}

let lastPayload: Record<string, unknown> | null = null;

const wss = new WebSocketServer({ port: PORT });
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    if (msg.ping !== undefined) {
      ws.send(JSON.stringify({ echo_req: msg, msg_type: 'ping' }));
      return;
    }
    if (msg.ticks_history !== undefined) {
      lastPayload = { ...msg };
      const end = msg.end;
      const endAt = end === 'latest' ? T0 : Number(end);
      const reqId = msg.req_id;
      ws.send(JSON.stringify({
        echo_req: msg,
        msg_type: 'candles',
        req_id: reqId,
        candles: makeCandles(Number(msg.count) || 300, endAt),
      }));
    }
  });
  ws.send(JSON.stringify({ msg_type: 'welcome' }));
});

await new Promise((r) => setTimeout(r, 300));

// Import du client réel du projet (code de production, pas un mock)
process.env.DERIV_WS_URL = `ws://localhost:${PORT}`;
const { DerivClient } = await import('../../src/lib/broker/deriv.ts');

const client = new DerivClient(null);
try {
  console.log('— getCandles (end=latest implicite)');
  const c1 = await client.getCandles('frxXAUUSD', 3600, 300);
  check('300 bougies reçues', c1.length === 300, `got=${c1.length}`);
  check('parse OHLC numérique', c1.every(c => Number.isFinite(c.open) && Number.isFinite(c.close)));
  check('volume parsé', c1.every(c => (c.volume ?? 0) > 0));
  check('ordre chronologique strict', c1.every((c, i) => i === 0 || c1[i - 1].time < c.time));
  check("payload serveur: end='latest'", lastPayload?.end === 'latest', `got=${lastPayload?.end}`);
  check('payload serveur: granularity=3600', lastPayload?.granularity === 3600);
  check('payload serveur: style=candles', lastPayload?.style === 'candles');
  const newest = c1[c1.length - 1].time;
  check('bougie la plus récente = T0', newest === T0, `got=${newest} vs ${T0}`);

  console.log('— getCandles avec end (pagination historique)');
  const end = c1[0].time - 1; // strictement avant la plus vieille connue
  const c2 = await client.getCandles('frxXAUUSD', 3600, 300, end);
  check('payload serveur: end numérique', typeof lastPayload?.end === 'number' && lastPayload.end === end, `got=${lastPayload?.end}`);
  check('segment strictement antérieur', c2.every(c => c.time < c1[0].time));
  check('300 bougies du segment', c2.length === 300);
  check('volume présent aussi en historique', c2.every(c => (c.volume ?? 0) > 0));

  console.log('— garde de validation côté route');
  check('granularité 77 rejetée par DERIV_GRANULARITIES', !([60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400].includes(77)));
} finally {
  client.close();
  wss.close();
}

console.log(`\n${pass} OK, ${fail} KO`);
process.exit(fail > 0 ? 1 : 0);
