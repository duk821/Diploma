import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { Role } from '../db/database.js'

export interface TokenPayload {
  sub: string
  role: Role
}

export function signToken(secret: string, expiresIn: string, userId: number, role: Role): string {
  return jwt.sign({ role } satisfies Omit<TokenPayload, 'sub'>, secret, {
    subject: String(userId),
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  })
}

export function verifyToken(secret: string, token: string): TokenPayload | null {
  try {
    const p = jwt.verify(token, secret, { algorithms: ['HS256'] }) as jwt.JwtPayload
    if (typeof p.sub !== 'string') return null
    return { sub: p.sub, role: p.role as Role }
  } catch {
    return null
  }
}

export const hashPassword = (password: string, cost: number) => bcrypt.hash(password, cost)
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash)

/** Хэрэглэгч олдоогүй үед ч bcrypt-ийн хугацаа ижил байхын тулд ашиглана (имэйл таах халдлагаас сэргийлнэ). */
export const DUMMY_HASH = bcrypt.hashSync('dtpms-dummy-password', 10)
