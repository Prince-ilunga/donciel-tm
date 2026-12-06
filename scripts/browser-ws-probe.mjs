// Preuve : un vrai navigateur (Chromium) arrive-t-il à joindre l'API
// WebSocket Deriv depuis CET IP datacenter, alors que Node `ws` reçoit 520 ?
// Si oui → le flux navigateur de la charte fonctionne pour tout utilisateur.
import { chromium } from 'playwright-core';

const EXEC = '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome';

const browser = await chromium.launch({
  executablePath: EXEC,
  args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();

// Test 1 : WebSocket Deriv depuis le contexte navigateur (IP identique à Node ws)
await page.setContent(`<div id="result">EN_COURS</div><script>
const r = document.getElementById('result');
const done = (v) => { r.textContent = v; };
try {
  const ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089&l=FR&brand=deriv');
  const t = setTimeout(() => done('RESULTAT=TIMEOUT'), 20000);
  ws.onopen = () => ws.send(JSON.stringify({ ping: 1, req_id: 1 }));
  ws.onmessage = (m) => { clearTimeout(t); done('RESULTAT=OK pong=' + String(m.data).slice(0, 80)); ws.close(); };
  ws.onerror = () => { clearTimeout(t); done('RESULTAT=ERREUR_WS'); };
} catch (e) { done('RESULTAT=EXCEPTION ' + e.message); }
</script>`, { waitUntil: 'domcontentloaded' });

await page.waitForFunction(
  () => document.getElementById('result')?.textContent?.startsWith('RESULTAT=') &&
        document.getElementById('result')?.textContent !== 'RESULTAT=EN_COURS',
  { timeout: 25000 }
);
console.log('Navigateur (même IP datacenter) :', await page.textContent('#result'));

await browser.close();
