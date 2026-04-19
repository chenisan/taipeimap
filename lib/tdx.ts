const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token'
const API_BASE = 'https://tdx.transportdata.tw/api/basic'

type TokenCache = { token: string; expiresAt: number }
let tokenCache: TokenCache | null = null

export async function getTdxToken(): Promise<string> {
  const now = Date.now()
  if (tokenCache && tokenCache.expiresAt > now + 30_000) return tokenCache.token

  const id = process.env.TDX_CLIENT_ID
  const secret = process.env.TDX_CLIENT_SECRET
  if (!id || !secret) throw new Error('TDX credentials missing')

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: id,
      client_secret: secret,
    }),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`TDX token ${res.status}: ${await res.text()}`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  tokenCache = { token: data.access_token, expiresAt: now + data.expires_in * 1000 }
  return data.access_token
}

type Entry = { data: unknown; storedAt: number }
const memoryCache = new Map<string, Entry>()
const inflight = new Map<string, Promise<unknown>>()

/**
 * Fetch with in-process cache. Freshness controlled by `ttlMs`.
 * If upstream fails (e.g. 429) but we have a cached value newer than `staleMs`, return it instead of throwing.
 */
export async function tdxFetch<T>(
  path: string,
  ttlMs = 30_000,
  staleMs = 10 * 60_000
): Promise<T> {
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`
  const finalUrl = url.includes('$format') ? url : `${url}${url.includes('?') ? '&' : '?'}$format=JSON`
  const now = Date.now()

  const cached = memoryCache.get(finalUrl)
  if (cached && now - cached.storedAt < ttlMs) return cached.data as T

  const existing = inflight.get(finalUrl)
  if (existing) return existing as Promise<T>

  const p = (async () => {
    try {
      const token = await getTdxToken()
      const res = await fetch(finalUrl, {
        headers: { authorization: `Bearer ${token}`, 'accept-encoding': 'gzip' },
        cache: 'no-store',
      })
      if (!res.ok) {
        const txt = await res.text().then((t) => t.slice(0, 200))
        if (cached && now - cached.storedAt < staleMs) return cached.data as T
        throw new Error(`TDX ${path} ${res.status}: ${txt}`)
      }
      const data = (await res.json()) as T
      memoryCache.set(finalUrl, { data, storedAt: Date.now() })
      return data
    } catch (e) {
      if (cached && now - cached.storedAt < staleMs) return cached.data as T
      throw e
    } finally {
      inflight.delete(finalUrl)
    }
  })()
  inflight.set(finalUrl, p)
  return p
}
