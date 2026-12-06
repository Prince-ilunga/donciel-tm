import type { BrokerConnectionTest } from './types';

// ═════════════════════════════════════════════════════════════
// Validation de connexion d'un compte Deriv — serveur OU navigateur.
//
// Contexte : Cloudflare bloque l'egress datacenter (Vercel, sandbox…)
// devant ws.derivws.com avec un HTTP 520 — voir
// docs/donciel-chart-pro/PLAN-FLUX-DERIV-NAVIGATEUR.md. Les navigateurs
// des utilisateurs (IP résidentielle) passent. Le panneau "Compte Deriv"
// valide donc le token dans le navigateur d'abord ; le serveur revalide
// s'il peut joindre Deriv, sinon il accepte la validation navigateur.
// ═════════════════════════════════════════════════════════════

/** Résultat de la sonde authorize exécutée dans le navigateur. */
export interface BrowserValidation {
  ok: boolean;
  loginId?: string;
  currency?: string;
  balance?: number;
  isVirtual?: boolean;
  scopes?: string[];
  /** Code d'erreur renvoyé par Deriv (ex: InvalidToken) ou 'NetworkError'. */
  errorCode?: string;
}

/** Codes Deriv qui prouvent que le token est invalide (réponse de l'API, définitif). */
const TOKEN_ERROR_CODES = new Set(['InvalidToken', 'AuthorizationRequired', 'UnrecognizedToken']);

/**
 * Assainit la sonde navigateur reçue du client : on ne conserve que des
 * champs typés et bornés — jamais de valeur brute arbitraire.
 */
export function sanitizeBrowserValidation(raw: unknown): BrowserValidation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const loginId = typeof r.loginId === 'string' ? r.loginId.slice(0, 40) : undefined;
  const currency = typeof r.currency === 'string' ? r.currency.slice(0, 12) : undefined;
  const balance =
    typeof r.balance === 'number' && Number.isFinite(r.balance) ? r.balance : undefined;
  const scopes = Array.isArray(r.scopes)
    ? r.scopes.filter((s): s is string => typeof s === 'string').slice(0, 10)
    : [];
  const errorCode = typeof r.errorCode === 'string' ? r.errorCode.slice(0, 60) : undefined;
  return { ok: r.ok === true, loginId, currency, balance, isVirtual: r.isVirtual === true, scopes, errorCode };
}

export function isTokenErrorCode(code: string | undefined): boolean {
  return !!code && TOKEN_ERROR_CODES.has(code);
}

/** Erreur réseau côté serveur (520 Cloudflare, timeout, DNS…) vs erreur Deriv typée. */
export function isDerivNetworkError(error: string | undefined): boolean {
  if (!error) return false;
  if (TOKEN_ERROR_CODES.has(error)) return false;
  return /Timeout|fetch failed|ECONN|Unexpected server response|\b(502|503|504|520|521|522|525)\b/i.test(error);
}

export type ConnectOutcome =
  | {
      accepted: true;
      source: 'server' | 'browser';
      loginId: string;
      currency?: string;
      balance?: number;
      isVirtual: boolean;
      scopes: string[];
    }
  | { accepted: false; error: string; permanent: boolean };

/**
 * Décide d'accepter ou non la connexion :
 * 1. le serveur a pu joindre Deriv → résultat serveur autoritaire ;
 * 2. serveur bloqué (réseau) + sonde navigateur OK → accepté via navigateur ;
 * 3. token invalide (réponse Deriv, quel que soit le chemin) → rejet définitif ;
 * 4. serveur bloqué sans sonde navigateur exploitable → rejet transitoire.
 */
export function mergeConnectValidation(
  serverTest: BrokerConnectionTest,
  browser: BrowserValidation | null
): ConnectOutcome {
  // 1. Serveur autoritaire
  if (serverTest.ok && serverTest.loginId) {
    return {
      accepted: true,
      source: 'server',
      loginId: serverTest.loginId,
      currency: serverTest.currency,
      balance: typeof serverTest.balance === 'number' ? serverTest.balance : undefined,
      isVirtual: !!serverTest.isVirtual,
      scopes: serverTest.scopes || [],
    };
  }

  const serverError = serverTest.error || '';

  // 3. Token invalide — réponse formelle de Deriv, définitive.
  if (
    !isDerivNetworkError(serverError) &&
    serverError &&
    TOKEN_ERROR_CODES.has(serverError.split(':')[0].trim())
  ) {
    return {
      accepted: false,
      permanent: true,
      error:
        'Token Deriv invalide ou révoqué. Crée un nouveau jeton sur app.deriv.com (Réglages → jetons API).',
    };
  }

  // 2. Serveur bloqué par le réseau → la sonde navigateur (IP résidentielle) tranche.
  if (browser?.ok && browser.loginId) {
    return {
      accepted: true,
      source: 'browser',
      loginId: browser.loginId,
      currency: browser.currency,
      balance: typeof browser.balance === 'number' ? browser.balance : undefined,
      isVirtual: !!browser.isVirtual,
      scopes: browser.scopes || [],
    };
  }

  // 3bis. La sonde navigateur elle-même a obtenu une réponse Deriv d'invalidité.
  if (isTokenErrorCode(browser?.errorCode)) {
    return {
      accepted: false,
      permanent: true,
      error:
        'Token Deriv invalide ou révoqué. Crée un nouveau jeton sur app.deriv.com (Réglages → jetons API).',
    };
  }

  // 4. Rien de fiable : rejet transitoire.
  if (isDerivNetworkError(serverError)) {
    return {
      accepted: false,
      permanent: false,
      error:
        'Impossible de joindre Deriv (réseau ou indisponibilité momentanée). Réessaie dans un instant.',
    };
  }
  return {
    accepted: false,
    permanent: true,
    error: serverError || 'Erreur inconnue lors de la connexion à Deriv.',
  };
}
