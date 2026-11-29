export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api<T>(path: string, options: { method?: string; data?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { method, data, signal } = options
  const response = await fetch(`/api${path}`, { method, signal, cache: 'no-store', credentials: 'same-origin',
    ...(data !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(response.status, result?.error ?? 'Không thể tải dữ liệu. Vui lòng thử lại.')
  return result as T
}
