import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { encryptSecret } from '@/lib/broker/crypto';
import { DerivClient, DerivError } from '@/lib/broker/deriv';
import {
  mergeConnectValidation,
  sanitizeBrowserValidation,
} from '@/lib/broker/connect-validation';

// ─── Compte broker connecté (Deriv) ───
// GET    : statut du compte (aucun secret renvoyé)
// POST   : connexion { token } — validation Deriv (authorize) puis stockage chiffré AES-256-GCM
// DELETE : déconnexion (suppression du compte + du token chiffré)
// Le token Deriv n'est JAMAIS renvoyé au navigateur, même chiffré.

const TOKEN_RE = /^[A-Za-z0-9]{4,128}$/;

/** La clé de chiffrement est-elle correctement configurée ? (sans lever d'exception) */
function encryptionConfigured(): boolean {
  const hex = process.env.BROKER_ENCRYPTION_KEY;
  return !!hex && /^[0-9a-fA-F]{64}$/.test(hex);
}

/** Message d'erreur Deriv lisible côté utilisateur. */
function friendlyDerivError(e: unknown): string {
  if (e instanceof DerivError) {
    if (['InvalidToken', 'AuthorizationRequired', 'UnrecognizedToken'].includes(e.code))
      return 'Token Deriv invalide ou révoqué. Crée un nouveau jeton sur app.deriv.com (Réglages → jetons API).';
    if (e.code === 'NoToken') return 'Aucun token fourni.';
    return `Erreur Deriv (${e.code}) : ${e.message}`;
  }
  if (e instanceof Error) {
    if (/Timeout|fetch failed|ECONN|Unexpected server response|\b(502|520|522|525)\b/i.test(e.message))
      return 'Impossible de joindre Deriv (réseau ou indisponibilité momentanée). Réessaie dans un instant.';
    return e.message;
  }
  return 'Erreur inconnue lors de la connexion à Deriv.';
}

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error || !result.user)
      return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });

    const account = await db.brokerAccount.findFirst({
      where: { userId: result.user.id, platform: 'DERIV' },
      select: {
        id: true, label: true, loginId: true, status: true, lastError: true,
        currency: true, balance: true, equity: true, scopes: true,
        isVirtual: true, lastSyncAt: true, updatedAt: true,
      },
    });

    return NextResponse.json({
      connected: !!account,
      account: account
        ? { ...account, scopes: account.scopes ? account.scopes.split(',').filter(Boolean) : [] }
        : null,
      encryptionConfigured: encryptionConfigured(),
    });
  } catch (error) {
    console.error('Broker account GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error || !result.user)
      return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const blocked = demoReadonlyGuard(result.user.email);
    if (blocked) return blocked;

    if (!encryptionConfigured()) {
      return NextResponse.json(
        {
          error:
            'Chiffrement non configuré sur le serveur : ajoute la variable BROKER_ENCRYPTION_KEY ' +
            '(openssl rand -hex 32) sur Vercel puis Redeploy.',
          code: 'EncryptionMissing',
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    const label = typeof body?.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 60) : 'Deriv';
    if (!TOKEN_RE.test(token)) {
      return NextResponse.json(
        { error: 'Format de token invalide (caractères alphanumériques uniquement).' },
        { status: 400 }
      );
    }

    // Sonde exécutée dans le navigateur (l'utilisateur valide le token depuis
    // son IP résidentielle — l'egress datacenter du serveur peut être bloqué
    // par Cloudflare, 520 ; voir docs/donciel-chart-pro/PLAN-FLUX-DERIV-NAVIGATEUR.md).
    const browserValidation = sanitizeBrowserValidation(body?.browserValidation);

    // Validation serveur (autoritaire quand Deriv est joignable depuis Vercel).
    const client = new DerivClient(token);
    let serverTest;
    try {
      serverTest = await client.testConnection();
    } catch (e) {
      serverTest = { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      client.close();
    }

    const outcome = mergeConnectValidation(serverTest, browserValidation);
    if (!outcome.accepted) {
      return NextResponse.json(
        { error: outcome.error, code: outcome.permanent ? 'InvalidToken' : 'NetworkError' },
        { status: outcome.permanent ? 400 : 503 }
      );
    }

    const data = {
      label,
      credentialsEncrypted: encryptSecret(token),
      loginId: outcome.loginId,
      status: 'active',
      lastError: null,
      currency: outcome.currency || 'USD',
      balance: typeof outcome.balance === 'number' ? outcome.balance : null,
      scopes: outcome.scopes.join(','),
      isVirtual: outcome.isVirtual,
      lastSyncAt: new Date(),
    };

    const existing = await db.brokerAccount.findFirst({
      where: { userId: result.user.id, platform: 'DERIV' },
      select: { id: true },
    });
    const account = existing
      ? await db.brokerAccount.update({ where: { id: existing.id }, data })
      : await db.brokerAccount.create({ data: { userId: result.user.id, ...data } });

    return NextResponse.json({
      connected: true,
      account: {
        id: account.id, label: account.label, loginId: account.loginId, status: account.status,
        currency: account.currency, balance: account.balance, equity: account.equity,
        scopes: outcome.scopes, isVirtual: account.isVirtual, lastSyncAt: account.lastSyncAt,
        updatedAt: account.updatedAt,
      },
      encryptionConfigured: true,
    });
  } catch (error) {
    console.error('Broker account POST error:', error);
    return NextResponse.json({ error: friendlyDerivError(error) }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const result = await getAuthUser();
    if (result.error || !result.user)
      return NextResponse.json({ error: 'Authentification requise' }, { status: 401 });
    const blocked = demoReadonlyGuard(result.user.email);
    if (blocked) return blocked;

    await db.brokerAccount.deleteMany({ where: { userId: result.user.id, platform: 'DERIV' } });
    return NextResponse.json({ connected: false });
  } catch (error) {
    console.error('Broker account DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
