// Autenticación: hash de contraseñas con scrypt y tokens JWT (HS256) firmados con JWT_SECRET.
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>
const KEYLEN = 64

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, KEYLEN)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')

export const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 días

export function signToken(userId: string, secret: string, now = Date.now()): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const iat = Math.floor(now / 1000)
  const payload = b64url(JSON.stringify({ sub: userId, iat, exp: iat + TOKEN_TTL_SECONDS }))
  const sig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
  return `${header}.${payload}.${sig}`
}

/** Devuelve el id de usuario si el token es válido y no ha expirado; si no, null. */
export function verifyToken(token: string, secret: string, now = Date.now()): string | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, sig] = parts
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest()
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const h = JSON.parse(Buffer.from(header, 'base64url').toString())
    if (h.alg !== 'HS256') return null
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (typeof p.sub !== 'string' || typeof p.exp !== 'number') return null
    if (p.exp * 1000 < now) return null
    return p.sub
  } catch {
    return null
  }
}
