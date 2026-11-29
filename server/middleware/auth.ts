import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { jwtVerify, SignJWT } from 'jose'
import mongoose, { type Types } from 'mongoose'
import { z } from 'zod'
import { employeeIdSchema } from '../../shared/schemas.js'
import { authSecret } from '../config/runtime.js'
import { RateLimits, Users } from '../models/database.js'

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const issuer = 'cresyn-work'
const cookieName = 'cresyn_session'
const sessionSeconds = 86400 * 7
const derive = promisify(scrypt)
export const emailSchema = z.email().trim().toLowerCase().max(254)
export const passwordSchema = z.string().min(12, 'Mật khẩu cần ít nhất 12 ký tự.').max(128)

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt, 64) as Buffer
  return `${salt}:${key.toString('hex')}`
}

export async function verifyPassword(password: string, stored?: string) {
  const [salt, expected] = (stored ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':')
  const key = await derive(password, salt, 64) as Buffer
  return timingSafeEqual(key, Buffer.from(expected, 'hex')) && !!stored
}

export function createInvite(employeeId: string, email: string) {
  return new SignJWT({ employeeId: employeeIdSchema.parse(employeeId), email: emailSchema.parse(email) })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer(issuer).setAudience('invite')
    .setIssuedAt().setExpirationTime('24h').sign(authSecret())
}

export async function readInvite(token: string) {
  const key = authSecret()
  try {
    const { payload } = await jwtVerify(token, key, { issuer, audience: 'invite', algorithms: ['HS256'] })
    return { employeeId: employeeIdSchema.parse(payload.employeeId), email: emailSchema.parse(payload.email) }
  } catch {
    throw new HttpError(403, 'Mã mời không hợp lệ hoặc đã hết hạn.')
  }
}

export async function sessionCookie(user: { _id: Types.ObjectId; sessionVersion: number }, remember: boolean) {
  const token = await new SignJWT({ version: user.sessionVersion, remember }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer).setAudience('session').setSubject(String(user._id)).setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + sessionSeconds).sign(authSecret())
  return cookie(token, remember ? sessionSeconds : undefined)
}

function cookie(value: string, maxAge?: number) {
  const secure = process.env.NODE_ENV === 'production' || process.env.VERCEL
  return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict${maxAge === undefined ? '' : `; Max-Age=${maxAge}`}${secure ? '; Secure' : ''}`
}

export const expiredSession = () => cookie('', 0)

export async function authenticate(request: Request) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)cresyn_session=([^;]+)/)?.[1]
  if (!token) throw new HttpError(401, 'Vui lòng đăng nhập.')
  const key = authSecret()
  const verified = await jwtVerify(token, key, { issuer, audience: 'session', algorithms: ['HS256'] }).catch(() => null)
  const { sub, version, remember } = verified?.payload ?? {}
  if (!sub || !mongoose.isObjectIdOrHexString(sub) || typeof version !== 'number') throw new HttpError(401, 'Phiên đăng nhập đã hết hạn.')
  const user = await Users.findOne({ _id: sub, sessionVersion: version })
  if (!user) throw new HttpError(401, 'Phiên đăng nhập đã hết hạn.')
  return { user, remember: remember !== false }
}

export function requireOrigin(request: Request) {
  const expected = process.env.APP_ORIGIN ?? new URL(request.url).origin
  if (request.headers.get('origin') !== expected) throw new HttpError(403, 'Nguồn yêu cầu không hợp lệ.')
}

export async function rateLimit(key: string, limit: number, window: number) {
  const digest = createHash('sha256').update(`${key}:${Math.floor(Date.now() / window)}`).digest('hex')
  const update = { $inc: { hits: 1 }, $setOnInsert: { expires: new Date(Math.ceil(Date.now() / window) * window + window) } }
  const count = await RateLimits.findOneAndUpdate({ key: digest }, update, { upsert: true, returnDocument: 'after' })
    .catch((error: { code?: number }) => {
      if (error.code !== 11000) throw error
      return RateLimits.findOneAndUpdate({ key: digest }, update, { returnDocument: 'after' })
    })
  if (!count || count.hits > limit) throw new HttpError(429, 'Quá nhiều yêu cầu. Vui lòng thử lại sau.')
}
