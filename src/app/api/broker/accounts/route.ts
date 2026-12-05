import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser, demoReadonlyGuard } from '@/lib/auth';
import { encryptSecret } from '@/lib/broker/crypto';
import { createAccountClient } from '@/lib/broker/deriv';

// ─── Comptes broker connectés (Phase 1 : Deriv lecture seule) ───
// GET  : liste des comptes (identifiants jamais exposés)
// POST : ajout d'un compte Deriv (test de connexion immédiat)

export async function GET() {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }

    const accounts = await db.brokerAccount.findMany({
      where: { userId: result.user.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        platform: true,
        label: true,
        status: true,
        lastError: true,
        currency: true,
        balance: true,
        equity: true,
        scopes: true,
        isVirtual: true,
        lastSyncAt: true,
        createdAt: true,
        _count: { select: { trades: true } },
      },
    });

    return NextResponse.json({ accounts });
  } catch (error) {
    console.error('Broker accounts GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAuthUser();
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    const readonlyGuard = demoReadonlyGuard(result.user.email);
    if (readonlyGuard) return readonlyGuard;

    const body = await request.json();
    const token: string = (body?.token || '').trim();
    const label: string = (body?.label || 'Deriv').trim() || 'Deriv';
    const platform: string = body?.platform || 'DERIV';

    if (!token) {
      return NextResponse.json({ error: 'Token Deriv requis' }, { status: 400 });
    }
    if (platform !== 'DERIV') {
      return NextResponse.json(
        { error: 'Plateforme non supportée en Phase 1 (DERIV uniquement)' },
        { status: 400 }
      );
    }

    // Test de connexion AVANT enregistrement (authorize — lecture uniquement).
    const client = createAccountClient(token);
    const test = await client.testConnection();
    client.close();

    if (!test.ok) {
      return NextResponse.json(
        {
          error: `Connexion Deriv échouée : ${test.error || 'token invalide'}. ` +
            'Vérifie que le token est actif et possède les autorisations "Lecture" + "Informations sur les transactions".',
        },
        { status: 400 }
      );
    }

    // Avertissement scopes : la Lecture est le minimum requis. Le scope
    // "trade" (Commerce) est optionnel — il débloque le trading DTrader.
    const scopes = test.scopes || [];
    if (!scopes.includes('read') && !scopes.includes('admin')) {
      return NextResponse.json(
        {
          error: 'Ce token n\'a pas l\'autorisation "Lecture". Crée un token avec au moins "Lecture" + "Informations sur les transactions" cochées.',
        },
        { status: 400 }
      );
    }

    // Limite : 3 comptes broker par utilisateur (suffisant en Phase 1).
    const count = await db.brokerAccount.count({ where: { userId: result.user.id } });
    if (count >= 3) {
      return NextResponse.json(
        { error: 'Maximum 3 comptes broker connectés pour le moment' },
        { status: 400 }
      );
    }

    const account = await db.brokerAccount.create({
      data: {
        userId: result.user.id,
        platform: 'DERIV',
        label,
        credentialsEncrypted: encryptSecret(token),
        status: 'active',
        currency: test.currency || null,
        balance: test.balance ?? null,
        equity: test.balance ?? null,
        scopes: scopes.length > 0 ? scopes.join(',') : null,
        isVirtual: test.isVirtual ?? false,
        lastSyncAt: new Date(),
      },
      select: {
        id: true,
        platform: true,
        label: true,
        status: true,
        currency: true,
        balance: true,
        scopes: true,
        isVirtual: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      account,
      info: {
        loginId: test.loginId,
        isVirtual: test.isVirtual,
        scopes,
      },
    });
  } catch (error) {
    console.error('Broker accounts POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
