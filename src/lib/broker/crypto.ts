import crypto from 'crypto';

/**
 * Chiffrement AES-256-GCM des identifiants broker (token Deriv…).
 * Clé : BROKER_ENCRYPTION_KEY — 64 caractères hex (32 octets).
 * Génère-en une avec : openssl rand -hex 32
 * Format stocké : base64( iv[12] | tag[16] | ciphertext )
 * ⚠️ Ne JAMAIS renvoyer la valeur déchiffrée au navigateur.
 */

function getKey(): Buffer {
  const hex = process.env.BROKER_ENCRYPTION_KEY;
  if (!hex || hex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(
      'BROKER_ENCRYPTION_KEY manquante ou invalide (64 caractères hex requis). ' +
      "Génère-en une avec : openssl rand -hex 32 — puis ajoute-la dans les variables d'environnement."
    );
  }
  return Buffer.from(hex, 'hex');
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptSecret(payload: string): string {
  const buf = Buffer.from(payload, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

/** Masque un secret pour l'affichage (ex: "abc…xyz") — sûr pour le client. */
export function maskSecret(plain: string): string {
  if (plain.length <= 8) return '••••••••';
  return `${plain.slice(0, 3)}…${plain.slice(-3)}`;
}
