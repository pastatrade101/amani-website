import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/*
 * Mailbox passwords at rest: AES-256-GCM with MAIL_SECRET_KEY.
 *
 *   v1.<key id>.<iv>.<tag>.<ciphertext>   (base64url parts)
 *
 * The account's id is the additional authenticated data, so a sealed password
 * opens only on the row it was written for: copying the column to another
 * account gives a decryption error, not a working login. The key id (first 8
 * hex of the key's SHA-256) says which key sealed it, so a key can be changed
 * with MAIL_SECRET_KEY_PREVIOUS still opening the older rows.
 *
 * A plaintext password lives only in memory, for the length of one connection.
 * Nothing here logs, and no error message carries a secret.
 */

export interface MailKeys {
  current: Buffer;
  previous?: Buffer | null;
}

export class MailSecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailSecretError';
  }
}

export function mailKeysFrom(config: { MAIL_SECRET_KEY?: string; MAIL_SECRET_KEY_PREVIOUS?: string }): MailKeys | null {
  if (!config.MAIL_SECRET_KEY) return null;
  return {
    current: Buffer.from(config.MAIL_SECRET_KEY, 'base64'),
    previous: config.MAIL_SECRET_KEY_PREVIOUS ? Buffer.from(config.MAIL_SECRET_KEY_PREVIOUS, 'base64') : null,
  };
}

const keyId = (key: Buffer) => createHash('sha256').update(key).digest('hex').slice(0, 8);
const b64 = (b: Buffer) => b.toString('base64url');

export interface MailSecret {
  password: string;
}

export function sealSecret(keys: MailKeys, accountId: string, secret: MailSecret): string {
  if (keys.current.length !== 32) throw new MailSecretError('MAIL_SECRET_KEY must be 32 bytes');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.current, iv);
  cipher.setAAD(Buffer.from(`mail-account:${accountId}`));
  const ct = Buffer.concat([cipher.update(JSON.stringify(secret), 'utf8'), cipher.final()]);
  return ['v1', keyId(keys.current), b64(iv), b64(cipher.getAuthTag()), b64(ct)].join('.');
}

export function openSecret(keys: MailKeys, accountId: string, sealed: string): MailSecret {
  const parts = sealed.split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') throw new MailSecretError('The stored password is in an unknown format');
  const [, kid, iv, tag, ct] = parts as [string, string, string, string, string];
  const key = [keys.current, keys.previous].find((k): k is Buffer => !!k && keyId(k) === kid);
  if (!key) throw new MailSecretError('The stored password was sealed with a key this server does not have (MAIL_SECRET_KEY changed?)');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(`mail-account:${accountId}`));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const plain = Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as MailSecret;
    if (typeof parsed?.password !== 'string') throw new Error('shape');
    return parsed;
  } catch {
    throw new MailSecretError('The stored password could not be opened; enter it again');
  }
}

/** True when the row was sealed with an older key and should be sealed again with the current one. */
export function needsReseal(keys: MailKeys, sealed: string): boolean {
  return sealed.split('.')[1] !== keyId(keys.current);
}
