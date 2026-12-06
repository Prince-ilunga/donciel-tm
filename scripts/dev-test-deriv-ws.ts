// Test réel du WS Deriv depuis le sandbox — URL navigateur exacte.
// Usage : bun scripts/dev-test-deriv-ws.ts
const APP_ID = '1089';
const urls = {
  avecBrand: `wss://ws.derivws.com/websockets/v3?app_id=${APP_ID}&l=FR&brand=deriv`,
  sansBrand: `wss://ws.derivws.com/websockets/v3?app_id=${APP_ID}&l=FR`,
};

async function testUrl(name: string, url: string) {
  console.log(`\n── ${name} ──`);
  console.log('URL:', url);
  const t0 = Date.now();
  try {
    const ws = new WebSocket(url);
    const result = await new Promise<{ ok: boolean; info: string }>((resolve) => {
      const to = setTimeout(() => resolve({ ok: false, info: 'TIMEOUT 12 s' }), 12000);
      ws.onopen = () => {
        console.log(`  ✓ ouvert en ${Date.now() - t0} ms — envoi ticks_history frxXAUUSD 900s count=2`);
        ws.send(JSON.stringify({ ticks_history: 'frxXAUUSD', style: 'candles', granularity: 900, count: 2, req_id: 1 }));
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data)) as { msg_type?: string; error?: { message?: string }; candles?: unknown[] };
        if (msg.error) { clearTimeout(to); resolve({ ok: false, info: `ERREUR API: ${msg.error.message}` }); return; }
        if (msg.msg_type === 'candles') {
          clearTimeout(to);
          resolve({ ok: true, info: `${msg.candles?.length} bougies reçues en ${Date.now() - t0} ms` });
        }
      };
      ws.onerror = () => { clearTimeout(to); resolve({ ok: false, info: 'ONERROR (handshake refusé)' }); };
      ws.onclose = (ev) => { clearTimeout(to); resolve({ ok: false, info: `ONCLOSE code=${ev.code} reason=${ev.reason || '(vide)'}` }); };
    });
    console.log(`  → ${result.ok ? '✓' : '✗'} ${result.info}`);
    try { ws.close(); } catch {}
    return result.ok;
  } catch (e) {
    console.log('  ✗ exception:', e instanceof Error ? e.message : e);
    return false;
  }
}

let ok = 0;
for (const [name, url] of Object.entries(urls)) {
  if (await testUrl(name, url)) ok++;
}
console.log(`\n═══ ${ok}/2 URL fonctionnelles ═══`);
process.exit(ok > 0 ? 0 : 1);
