export const localMongoUriPath = '.local/mongo-uri'

export function authSecret() {
  const value = process.env.AUTH_SECRET
  if (!value || value.length < 32) throw new Error('AUTH_SECRET phải có ít nhất 32 ký tự.')
  return new TextEncoder().encode(value)
}

export function liveConfig() {
  const minutes = Number(process.env.CRESYN_SYNC_INTERVAL_MINUTES ?? 60)
  const interval = (Number.isFinite(minutes) ? Math.min(1440, Math.max(15, minutes)) : 60) * 60_000
  if (process.env.CRESYN_LIVE_SYNC_ENABLED !== 'true') return { enabled: false as const, interval }
  try {
    const url = new URL(process.env.CRESYN_APPROVED_URL ?? '')
    const token = process.env.CRESYN_APPROVED_TOKEN
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && token) {
      return { enabled: true as const, url, token, interval }
    }
  } catch {
    // An incomplete integration leaves live sync disabled.
  }
  return { enabled: false as const, interval }
}
