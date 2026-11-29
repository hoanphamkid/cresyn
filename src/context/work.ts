import { createContext, useContext } from 'react'
import type { Settings } from '../../shared/attendance'
import type { Profile } from '../types'

export type WorkContext = {
  profile: Profile; settings: Settings; month: string; setMonth: (month: string) => void
  version: number; refresh: (date?: string) => void; saveSettings: (settings: Settings) => Promise<void>
  logout: () => Promise<void>; syncing: boolean; sync: () => Promise<void>
  selectDay: (date: string, employeeId?: string) => void
}

export const Work = createContext<WorkContext | null>(null)

export function useWork() {
  const value = useContext(Work)
  if (!value) throw new Error('Work context missing')
  return value
}
