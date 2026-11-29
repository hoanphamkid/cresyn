import { useEffect, useState } from 'react'
import { api } from '../services/api'

export function useResource<T>(path: string, version: number) {
  const key = `${path}|${version}`
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key: '', data: null, error: '' })
  useEffect(() => {
    const controller = new AbortController()
    api<T>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setState({ key, data, error: '' })
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setState({ key, data: null, error: error.message })
    })
    return () => controller.abort()
  }, [key, path])
  return state.key === key ? state : { data: null, error: '' }
}
