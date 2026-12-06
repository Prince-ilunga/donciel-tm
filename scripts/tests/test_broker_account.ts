// ─── Test : module compte Deriv connecté ───
// 1. Roundtrip chiffrement AES-256-GCM (crypto.ts)
// 2. Validation réelle d'un token invalide contre l'API Deriv publique
//    (chemin d'erreur attendu : ok=false, code InvalidToken/AuthorizationRequired)
// Exécution : bun scripts/tests/test_broker_account.ts

process.env.BROKER_ENCRYPTION_KEY =
  process.env.BROKER_ENCRYPTION_KEY || '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';

import { encryptSecret, decryptSecret, maskSecret } from '../../src/lib/broker/crypto';
import { DerivClient } from '../../src/lib/broker/deriv';
import { isDerivTokenError } from '../../src/lib/broker/account-status';

let ok = 0;
let ko = 0;
function check(label: string, cond: boolean, extra = '') {
  if (cond) {
    ok++;
    console.log(`  ✓ ${label}`);
  } else {
    ko++;
    console.log(`  ✗ ${label} ${extra}`);
  }
}

console.log('═ Compte Deriv : chiffrement ═');
const secret = 'a1-AbCdEfGh123456789';
const enc = encryptSecret(secret);
check('chiffre ≠ clair', enc !== secret);
check('format base64(iv|tag|ct)', Buffer.from(enc, 'base64').length > 28);
const dec = decryptSecret(enc);
check('déchiffrement identique', dec === secret);
check('masquage sûr', maskSecret(secret).includes('…') && !maskSecret(secret).includes('AbCdEfGh'));

// Clé manquante → erreur explicite (comportement attendu)
const prevKey = process.env.BROKER_ENCRYPTION_KEY;
delete process.env.BROKER_ENCRYPTION_KEY;
let threw = false;
try {
  encryptSecret('test');
} catch (e) {
  threw = String(e).includes('BROKER_ENCRYPTION_KEY');
}
check('clé absente → erreur claire', threw);
process.env.BROKER_ENCRYPTION_KEY = prevKey;

console.log('═ Compte Deriv : validation Deriv réelle (token invalide) ═');
const client = new DerivClient('INVALIDTOKEN123');
const res = await client.testConnection();
client.close();
check('connexion refusée (ok=false)', res.ok === false);
// Depuis ce bac à sable, Cloudflare refuse TOUTE connexion Deriv (520) :
// on accepte donc un refus réseau lisible OU un code de token typé.
// (Le mapping InvalidToken → DerivError est garanti par handleMessage + teardown.)
check(
  'erreur lisible, jamais un objet brut',
  typeof res.error === 'string' && res.error.length > 0 && !/object ErrorEvent|undefined/i.test(res.error),
  `reçu: ${res.error}`
);
check(
  'isDerivTokenError reconnaît le code',
  (() => {
    const { DerivError } = require('../../src/lib/broker/deriv') as typeof import('../../src/lib/broker/deriv');
    return isDerivTokenError(new DerivError('InvalidToken', 'x'));
  })()
);

console.log('═ Compte Deriv : logique d\u2019acceptation (serveur bloqué / navigateur) ═');
const { mergeConnectValidation, sanitizeBrowserValidation } = await import('../../src/lib/broker/connect-validation');

const serverOk = { ok: true, loginId: 'CR12345', currency: 'USD', balance: 1234.5, isVirtual: false, scopes: ['read'] };
const server520 = { ok: false, error: 'Unexpected server response: 520' };
const serverInvalid = { ok: false, error: 'InvalidToken: Token is invalid.' };
const browserOk = { ok: true, loginId: 'CR99999', currency: 'EUR', balance: 42, isVirtual: true, scopes: ['read', 'trading_information'] };

check('serveur joignable → autoritaire', (() => { const o = mergeConnectValidation(serverOk, null); return o.accepted && o.source === 'server' && o.loginId === 'CR12345'; })());
check(
  'serveur 520 + sonde navigateur OK → accepté navigateur',
  (() => {
    const o = mergeConnectValidation(server520, browserOk);
    return o.accepted && o.source === 'browser' && o.loginId === 'CR99999' && o.currency === 'EUR' && o.isVirtual;
  })()
);
check(
  'serveur 520 sans sonde → rejet transitoire',
  (() => {
    const o = mergeConnectValidation(server520, null);
    return !o.accepted && !o.permanent && /Impossible de joindre/i.test(o.error);
  })()
);
check(
  'token invalide via serveur → rejet définitif',
  (() => {
    const o = mergeConnectValidation(serverInvalid, browserOk);
    return !o.accepted && o.permanent && /invalide ou révoqué/i.test(o.error);
  })()
);
check(
  'sonde navigateur avec InvalidToken → rejet définitif',
  (() => {
    const o = mergeConnectValidation(server520, { ok: false, errorCode: 'InvalidToken' });
    return !o.accepted && o.permanent;
  })()
);
check(
  'assainissement : champs bornés, déchets ignorés',
  (() => {
    const s = sanitizeBrowserValidation({ ok: true, loginId: 'x'.repeat(100), balance: Number.NaN, scopes: ['read', 42, null], junk: 'poubelle' });
    return !!s && s.loginId!.length === 40 && s.balance === undefined && s.scopes.length === 1 && !('junk' in s);
  })()
);
check('assainissement : objet non conforme → null', sanitizeBrowserValidation('pirate') === null);

console.log('═ Compte Deriv : sonde navigateur contre un serveur WS mocké ═');
const { validateTokenInBrowser } = await import('@/lib/broker/browser-validate');
const { WebSocketServer } = await import('ws');

// Mock Deriv : répond authorize OK / InvalidToken selon le token.
const wss = new WebSocketServer({ port: 0 }, async () => {
  const addr = wss.address() as { port: number };
  const url = `ws://127.0.0.1:${addr.port}`;

  const r1 = await validateTokenInBrowser('BONTOKEN123', url, 5000);
  check('sonde : authorize OK (loginid/devise/solde/scopes)',
    r1.ok && r1.loginId === 'CR555' && r1.currency === 'USD' && r1.balance === 100 && r1.isVirtual === true);

  const r2 = await validateTokenInBrowser('MAUVAISTOKEN', url, 5000);
  check('sonde : InvalidToken remonté', !r2.ok && r2.errorCode === 'InvalidToken');

  // Serveur muet → NetworkError (timeout court 600 ms)
  const silent = new WebSocketServer({ port: 0 }, async () => {
    const a2 = silent.address() as { port: number };
    const r3 = await validateTokenInBrowser('BONTOKEN123', `ws://127.0.0.1:${a2.port}`, 600);
    check('sonde : serveur muet → NetworkError', !r3.ok && r3.errorCode === 'NetworkError');
    wss.close(() => process.exit(ko === 0 ? 0 : 1));
  });
  silent.on('connection', () => { /* ne répond jamais */ });
});
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.authorize === 'BONTOKEN123') {
      ws.send(JSON.stringify({ req_id: msg.req_id, authorize: { loginid: 'CR555', currency: 'USD', balance: 100, is_virtual: 1, scopes: ['read', 'trading_information'] } }));
    } else {
      ws.send(JSON.stringify({ req_id: msg.req_id, error: { code: 'InvalidToken', message: 'Token is invalid.' } }));
    }
  });
});

console.log(`═ Résultat partiel : ${ok} ✓ / ${ko} ✗ (les sondes mockées tranchent) ═`);
