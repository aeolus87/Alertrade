import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto'
import { mergeUserPreferences, type UserPreferences } from '@alertrade/core'
import { getDb } from './db.js'

export type { UserPreferences }

export type UserDoc = {
  _id?: unknown
  email: string
  passwordHash: string
  salt: string
  createdAt: Date
}

export type UserPublic = {
  id: string
  email: string
}

function users() {
  return getDb().collection<UserDoc>('users')
}

function watchlists() {
  return getDb().collection<{ userId: string; symbols: string[] }>('watchlists')
}

function preferences() {
  return getDb().collection<{ userId: string; prefs: UserPreferences }>('preferences')
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex')
}

export async function createUser(email: string, password: string): Promise<UserPublic> {
  const normalized = email.trim().toLowerCase()
  const existing = await users().findOne({ email: normalized })
  if (existing) throw new Error('Email already registered')

  const salt = randomBytes(16).toString('hex')
  const passwordHash = hashPassword(password, salt)
  const result = await users().insertOne({
    email: normalized,
    passwordHash,
    salt,
    createdAt: new Date(),
  })

  return { id: String(result.insertedId), email: normalized }
}

export async function verifyUser(email: string, password: string): Promise<UserPublic | null> {
  const normalized = email.trim().toLowerCase()
  const user = await users().findOne({ email: normalized })
  if (!user) return null

  const hash = hashPassword(password, user.salt)
  const a = Buffer.from(hash, 'hex')
  const b = Buffer.from(user.passwordHash, 'hex')
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null

  return { id: String(user._id), email: user.email }
}

export async function getUserById(id: string): Promise<UserPublic | null> {
  const { ObjectId } = await import('mongodb')
  if (!ObjectId.isValid(id)) return null
  const user = await users().findOne({ _id: new ObjectId(id) })
  if (!user) return null
  return { id: String(user._id), email: user.email }
}

export async function getWatchlist(userId: string): Promise<string[]> {
  const doc = await watchlists().findOne({ userId })
  return doc?.symbols ?? []
}

export async function addToWatchlist(userId: string, symbol: string): Promise<string[]> {
  const upper = symbol.toUpperCase()
  const doc = await watchlists().findOne({ userId })
  const symbols = doc?.symbols ?? []
  if (!symbols.includes(upper)) symbols.push(upper)
  await watchlists().updateOne({ userId }, { $set: { symbols } }, { upsert: true })
  return symbols
}

export async function removeFromWatchlist(userId: string, symbol: string): Promise<string[]> {
  const upper = symbol.toUpperCase()
  const doc = await watchlists().findOne({ userId })
  const symbols = (doc?.symbols ?? []).filter((s) => s !== upper)
  await watchlists().updateOne({ userId }, { $set: { symbols } }, { upsert: true })
  return symbols
}

export async function getPreferences(userId: string): Promise<UserPreferences> {
  const doc = await preferences().findOne({ userId })
  return mergeUserPreferences(doc?.prefs ?? {})
}

export async function updatePreferences(
  userId: string,
  patch: Partial<UserPreferences>,
): Promise<UserPreferences> {
  const current = await getPreferences(userId)
  const prefs = mergeUserPreferences({ ...current, ...patch })
  await preferences().updateOne({ userId }, { $set: { prefs } }, { upsert: true })
  return prefs
}

export function signToken(payload: { sub: string; email: string }, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000) })).toString(
    'base64url',
  )
  const data = `${header}.${body}`
  const sig = createHmac('sha256', secret).update(data).digest('base64url')
  return `${data}.${sig}`
}

export function verifyToken(token: string, secret: string): { sub: string; email: string } | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const data = `${parts[0]}.${parts[1]}`
  const expected = createHmac('sha256', secret).update(data).digest('base64url')
  if (expected !== parts[2]) return null
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as {
      sub: string
      email: string
    }
    return payload
  } catch {
    return null
  }
}
