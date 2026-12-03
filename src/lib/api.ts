// NestJS API client. Cookie (httpOnly) нь /api rewrite-аар нэг origin тул автоматаар явна.
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message)
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export async function api<T = unknown>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    // FormData (файл) үед browser өөрөө multipart boundary тавина
    headers: body === undefined || body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const e = data?.error
    const err = new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Алдаа (${res.status})`, e?.fields)
    // Session дууссан/хүчингүй: нэвтрэх хуудас руу (auth/me өөрөө шийднэ).
    if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`
    }
    throw err
  }
  return data as T
}

export const get = <T>(path: string) => api<T>(path)
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, 'POST', body)
export const put = <T>(path: string, body: unknown) => api<T>(path, 'PUT', body)
export const patch = <T>(path: string, body: unknown) => api<T>(path, 'PATCH', body)
export const del = <T>(path: string) => api<T>(path, 'DELETE')

/** Query string; хоосон утгыг орхино. */
export function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v))
  const str = s.toString()
  return str ? `?${str}` : ''
}
