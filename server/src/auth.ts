import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

// scrypt com N=2^15: ~50 ms por tentativa num PC comum — imperceptível no
// login, caro o bastante para força bruta offline se o banco vazar.
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, N, r, p, saltB64, keyB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: PARAMS.maxmem,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Hash fixo para gastar o mesmo tempo quando o usuário não existe —
// assim o tempo de resposta não entrega quais nomes de usuário estão em uso.
let dummyHash: Promise<string> | null = null;
export async function burnPasswordTime(password: string) {
  dummyHash ??= hashPassword('elo-dummy-password');
  await verifyPassword(password, await dummyHash);
}

/** Token opaco de sessão. No banco só guardamos o SHA-256 dele. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// ------------------------------------------------------ rate limiting -----
// Balde de fichas em memória. Suficiente para um servidor só; se um dia
// rodar em várias instâncias, isso vai para o Redis.
const buckets = new Map<string, { tokens: number; updated: number }>();

export function allow(key: string, capacity: number, refillPerSecond: number): boolean {
  if (process.env.ELO_RATE_LIMIT === 'off') return true;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: capacity, updated: now };
  b.tokens = Math.min(capacity, b.tokens + ((now - b.updated) / 1000) * refillPerSecond);
  b.updated = now;
  const ok = b.tokens >= 1;
  if (ok) b.tokens -= 1;
  buckets.set(key, b);
  return ok;
}

setInterval(() => {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [k, b] of buckets) if (b.updated < cutoff) buckets.delete(k);
}, 60_000).unref();
