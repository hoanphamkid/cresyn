import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { defaultSalary, localDate, type Settings } from '../shared/attendance'
import { Brand, ErrorBlock, Skeleton } from './components/ui'
import { Work } from './context/work'
import { Workspace } from './layouts/Workspace'
import { SignIn } from './pages/SignIn'
import { ApiError, api } from './services/api'
import type { AttendanceDay, Profile, Sync, SyncResult } from './types'
import './styles.css'

const fallbackSettings: Settings = { theme: 'system', salary: defaultSalary }

function App() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<Settings>(fallbackSettings)
  const [month, setMonth] = useState(() => localDate().slice(0, 7))
  const [initial, setInitial] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [notice, setNotice] = useState('')
  const [day, setDay] = useState<AttendanceDay | null>(null)
  const session = useRef(0)
  const email = profile?.email

  const initialize = useCallback(async () => {
    setError('')
    let failure: unknown
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const user = await api<Profile>('/profile')
        const prefs = await api<Settings>('/settings')
        setProfile(user); setSettings(prefs)
        setMonth(user.latestDate?.slice(0, 7) ?? localDate().slice(0, 7))
        setInitial(false)
        return
      } catch (error) {
        failure = error
        if (!(error instanceof ApiError && error.status === 503) || attempt === 2) break
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)))
      }
    }
    if (failure instanceof ApiError && failure.status === 401) setProfile(null)
    else setError((failure as Error)?.message ?? 'Không thể tải dữ liệu. Vui lòng thử lại.')
    setInitial(false)
  }, [])
  useEffect(() => { void initialize() }, [initialize])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function theme() {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#141c19' : '#f5f7f5')
    }
    theme(); media.addEventListener('change', theme)
    return () => media.removeEventListener('change', theme)
  }, [settings.theme])

  useEffect(() => {
    if (!email) return
    const controller = new AbortController()
    async function openSync() {
      try {
        const status = await api<Sync>('/sync/status', { signal: controller.signal })
        if (!status.enabled || !status.autoSync || status.active || (status.retryAfter && Date.parse(status.retryAfter) > Date.now())) return
        const result = await api<SyncResult>('/sync', { method: 'POST', data: { mode: 'open' }, signal: controller.signal })
        if (result.outcome === 'success' || result.outcome === 'unavailable') setVersion((value) => value + 1)
        if (result.outcome === 'success') setProfile(await api<Profile>('/profile', { signal: controller.signal }))
      } catch {
        // The workspace already shows the stored data or the API error.
      }
    }
    void openSync()
    return () => controller.abort()
  }, [email])

  const state = useMemo(() => ({ profile, settings, month, setMonth, version, syncing,
    selectDay(date: string, employeeId?: string) { setDay({ date, employeeId }) },
    refresh(nextDate?: string) {
      const generation = session.current
      if (nextDate) setMonth(nextDate.slice(0, 7))
      setVersion((value) => value + 1)
      void Promise.all([api<Profile>('/profile'), api<Settings>('/settings')]).then(([user, prefs]) => {
        if (session.current === generation) { setProfile(user); setSettings(prefs) }
      }).catch((error) => {
        if (session.current === generation) setNotice((error as Error).message)
      })
    },
    async saveSettings(value: Settings) {
      setSettings(await api<Settings>('/settings', { method: 'PUT', data: value }))
      setVersion((value) => value + 1)
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' })
      session.current++
      setProfile(null); setDateAndNotice(); setSettings(fallbackSettings); setSyncing(false)
    },
    async sync() {
      const generation = session.current
      setSyncing(true)
      try {
        const result = await api<SyncResult>('/sync', { method: 'POST', data: { mode: 'manual' } })
        if (session.current !== generation) return
        setVersion((value) => value + 1)
        setNotice({ success: 'Đã đồng bộ dữ liệu chấm công.', unavailable: 'Mất kết nối Cresyn. Dữ liệu đã lưu vẫn khả dụng.', disabled: 'Đồng bộ trực tiếp đang tắt.', waiting: 'Đang trong thời gian chờ giữa hai lần đồng bộ.' }[result.outcome])
        if (result.outcome === 'success') {
          const user = await api<Profile>('/profile')
          if (session.current === generation) setProfile(user)
        }
      } catch (error) { if (session.current === generation) setNotice((error as Error).message) }
      finally { if (session.current === generation) setSyncing(false) }
    },
  }), [profile, settings, month, version, syncing])

  function setDateAndNotice() { setDay(null); setNotice('') }

  if (initial || error) return <main className="loading-screen"><Brand />{error ? <ErrorBlock error={error} retry={initialize} /> : <Skeleton />}</main>
  if (!profile) return <SignIn onSignedIn={initialize} />
  return <Work.Provider value={{ ...state, profile }}><Workspace day={day} closeDay={() => setDay(null)} notice={notice} clearNotice={() => setNotice('')} /></Work.Provider>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
