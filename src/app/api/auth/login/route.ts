import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparePassword, createToken, setAuthCookie, isSecureRequest } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email et mot de passe requis' },
        { status: 400 }
      );
    }

    const user = await db.user.findUnique({ where: { email } });

    if (!user) {
      return NextResponse.json(
        { error: 'Email ou mot de passe incorrect' },
        { status: 401 }
      );
    }

    const isValid = await comparePassword(password, user.password);
    if (!isValid) {
      return NextResponse.json(
        { error: 'Email ou mot de passe incorrect' },
        { status: 401 }
      );
    }

    // Porte d'approbation : un compte « pending » ne bloque la connexion
    // que si l'approbation manuelle est activée
    // (AUTO_APPROVE_REGISTRATIONS === 'false'). Par défaut les
    // inscriptions sont auto-approuvées, donc un « pending » historique
    // ne doit pas enfermer l'utilisateur (il ne pourrait jamais se faire
    // approuver sans pouvoir se connecter). Les « rejected » restent
    // bloqués dans tous les cas.
    const requireApproval = process.env.AUTO_APPROVE_REGISTRATIONS === 'false';
    if (user.status === 'rejected' || (user.status !== 'approved' && requireApproval)) {
      return NextResponse.json(
        { error: 'Votre compte n\'a pas encore été approuvé' },
        { status: 403 }
      );
    }

    const token = await createToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.json({
      message: 'Connexion réussie',
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        language: user.language,
      },
    });

    response.headers.set('Set-Cookie', setAuthCookie(token, isSecureRequest(request)));
    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la connexion' },
      { status: 500 }
    );
  }
}
