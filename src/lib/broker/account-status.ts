// ═════════════════════════════════════════════════════════════
// Utilitaire : distingue une erreur de token Deriv (révoqué/expiré)
// d'une erreur réseau transitoire (520 Cloudflare, timeout…).
// Seules les erreurs d'authentification doivent désactiver un compte
// — pas une coupure réseau momentanée.
// ═════════════════════════════════════════════════════════════

import { DerivError } from './deriv';

/** Codes Deriv qui indiquent un token invalide, révoqué ou expiré. */
const TOKEN_ERROR_CODES = new Set(['InvalidToken', 'AuthorizationRequired', 'UnrecognizedToken']);

export function isDerivTokenError(e: unknown): boolean {
  return e instanceof DerivError && TOKEN_ERROR_CODES.has(e.code);
}

/** Message d'erreur lisible pour une exception quelconque. */
export function errorMessageFor(e: unknown): string {
  return e instanceof Error ? e.message : 'Erreur Deriv';
}
