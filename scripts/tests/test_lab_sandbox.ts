// ─── Test du sandbox DONCIEL INDICATOR LAB (worker réel) ───
// Exécute le VRAI code du worker (workerSource) dans un Worker bun,
// avec des bougies synthétiques, et valide plots/signals/validation/timeout.
import fs from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

// Extrait workerSource() depuis sdk.ts en exécutant le module dans un contexte
// avec Blob/URL mockés (bun Worker accepte un chemin fichier → on écrit la source).
const sdkSrc = fs.readFileSync('/home/z/my-project/donciel-tm/src/lib/chart/sdk.ts', 'utf8');
// Stub : on évalue uniquement workerSource() en extrayant la fonction via un hack propre :
// bun peut importer le module TS directement (Blob/URL existent dans bun).
process.env.DERIV_WS_URL = 'ws://localhost:1'; // jamais utilisé ici
const mod = await import('/home/z/my-project/donciel-tm/src/lib/chart/sdk.ts');
const source = mod.runCustomIndicator;

// Bougies synthétiques déterministes
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const candles = Array.from({ length: 500 }, (_, i) => {
  const o = 100 + Math.sin(i / 11) * 5;
  const c = o + (rnd() - 0.5) * 2;
  return {
    time: 1704067200 + i * 3600,
    open: o, high: Math.max(o, c) + rnd(), low: Math.min(o, c) - rnd(),
    close: c, volume: 500 + Math.floor(rnd() * 300),
  };
});

function runWorker(script: string, message: unknown, timeoutMs = 4000): Promise<Record<string, unknown>> {
  const tmp = path.join('/tmp', `donciel-worker-${Date.now()}-${Math.random().toString(36).slice(2)}.js`);
  fs.writeFileSync(tmp, script);
  return new Promise((resolve) => {
    const worker = new Worker(tmp);
    const timer = setTimeout(() => { worker.terminate(); resolve({ __timeout: true }); }, timeoutMs);
    worker.onmessage = (ev: MessageEvent) => { clearTimeout(timer); worker.terminate(); resolve(ev.data as Record<string, unknown>); };
    worker.onerror = (e: ErrorEvent) => { clearTimeout(timer); worker.terminate(); resolve({ ok: false, error: String(e.message) }); };
    worker.postMessage(message);
  });
}

console.log('— Sandbox worker : indicateur de l\'exemple SDK');
const { SAMPLE_INDICATOR_CODE } = mod;
// Reconstruit la source du worker exacte : réutilise la chaîne du module via
// un accès direct à workerSource (non exporté) → on la régénère en important
// le texte via un eval contrôlé du fichier ? Non : on extrait par regex.
const workerFnMatch = sdkSrc.match(/function workerSource\(\): string \{[\s\S]*?return `\n([\s\S]*?)`;\n\}/);
check('source worker extractible', !!workerFnMatch);
const workerCode = workerFnMatch
  ? workerFnMatch[1]
      .replace('${MAX_PLOTS}', '8')
      .replace('${MAX_SIGNALS}', '5000')
  : '';

const res1 = await runWorker(workerCode, { code: SAMPLE_INDICATOR_CODE, candles, params: {} });
check('run ok', res1.ok === true, JSON.stringify(res1).slice(0, 120));
const plots = (res1.plots ?? []) as Array<{ title: string; data: unknown[]; color: string }>;
check('2 plots (EMA rapide/lente)', plots.length === 2, `got=${plots.length}`);
check('plots avec données', plots.every(p => Array.isArray(p.data) && p.data.length > 400));
const signals = (res1.signals ?? []) as Array<{ time: number; direction: string }>;
check('signaux générés (crossovers)', signals.length > 0 && signals.every(s => s.direction === 'up' || s.direction === 'down'), `n=${signals.length}`);
check('meta overlay=true', (res1.meta as { overlay?: boolean })?.overlay === true);

console.log('— Sandbox : erreurs de script');
const res2 = await runWorker(workerCode, { code: 'throw new Error("boom volontaire");', candles, params: {} });
check('erreur capturée proprement', res2.ok === false && String(res2.error).includes('boom volontaire'), JSON.stringify(res2).slice(0, 100));
const res3 = await runWorker(workerCode, { code: 'syntaxe invalide ((', candles, params: {} });
check('erreur de syntaxe capturée', res3.ok === false, JSON.stringify(res3).slice(0, 100));

console.log('— Sandbox : sécurité réseau');
const res4 = await runWorker(workerCode, {
  code: 'let r = "aucun"; try { r = typeof fetch; } catch (e) { r = "throw"; } plot([close[0]], { title: "fetch=" + r });',
  candles, params: {},
});
const p4 = (res4.plots ?? []) as Array<{ title: string }>;
check('fetch supprimé du sandbox', res4.ok === true && p4[0]?.title === 'fetch=undefined', JSON.stringify(p4?.[0]));

console.log('— Sandbox : limites');
const res5 = await runWorker(workerCode, {
  code: 'for (let i = 0; i < 12; i++) plot(close, { title: "p" + i });',
  candles, params: {},
});
check('> 8 plots rejeté', res5.ok === false && String(res5.error).includes('Trop de séries'), JSON.stringify(res5).slice(0, 100));
const res6 = await runWorker(workerCode, {
  code: 'plot(close.map(v => "pas-un-nombre"), { title: "bad" });',
  candles, params: {},
});
check('valeurs non numériques filtrées/validées', res6.ok === true && ((res6.plots as unknown[])[0] as { data: unknown[] })?.data.length === 0, JSON.stringify(res6).slice(0, 120));

// runCustomIndicator (API main-thread) : script vide
const r7 = await source('', candles, {});
check('script vide rejeté', r7.ok === false);
const r8 = await source('plot(close, {});', [], {});
check('aucune bougie rejeté', r8.ok === false);
console.log(`\n${pass} OK, ${fail} KO`);
process.exit(fail > 0 ? 1 : 0);
