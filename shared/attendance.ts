import type { Attendance, SalarySettings } from './schemas.js'
export type { Attendance, SalarySettings, Settings } from './schemas.js'

export const TIMEZONE = 'Asia/Ho_Chi_Minh'
export const defaultSalary = { day: 0, night: 0, sunday: 0, overtimeRate: 0, overtimeAfter: 0, breakMinutes: 0, allowance: 0, bonus: 0, deduction: 0 }
export type Shift = 'day' | 'night' | 'other'
export const manualAttendanceFields = ['shiftCode', 'checkIn', 'checkOut'] as const
export type ManualAttendanceField = (typeof manualAttendanceFields)[number]
export type ManualAttendanceEntry = Pick<Attendance, ManualAttendanceField | 'date'>
export type AttendanceView = Attendance & { manualFields?: ManualAttendanceField[] }

export function localDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE }).format(date)
}

export function addMonths(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

export function monthRange(month: string) {
  const end = new Date(`${addMonths(month, 1)}-01T00:00:00Z`)
  end.setUTCDate(0)
  return { from: `${month}-01`, to: end.toISOString().slice(0, 10) }
}

export function shiftOf(row: Attendance): Shift {
  if (row.shiftCode === '8H_THAYDOI') return 'day'
  if (row.shiftCode === '20H_THAYDOI') return 'night'
  return 'other'
}

export const missing = (row: Attendance) => !row.checkIn || !row.checkOut
const seconds = (time: string) => time.split(':').reduce((total, part) => total * 60 + Number(part), 0)

export function duration(row: Attendance): number | null {
  if (!row.checkIn || !row.checkOut) return null
  const difference = seconds(row.checkOut) - seconds(row.checkIn)
  if (difference >= 0) return difference
  return shiftOf(row) === 'night' ? difference + 86400 : null
}

export function summarize(rows: Attendance[]) {
  return rows.reduce((summary, row) => {
    if (row.checkIn || row.checkOut) {
      summary.attended++
      if (shiftOf(row) === 'day') summary.day++
      if (shiftOf(row) === 'night') summary.night++
    }
    if (missing(row)) summary.missing++
    summary.seconds += duration(row) ?? 0
    return summary
  }, { attended: 0, day: 0, night: 0, missing: 0, seconds: 0 })
}

export function estimateSalary(rows: Attendance[], config: SalarySettings) {
  let shifts = 0
  let sunday = 0
  let overtimeSeconds = 0
  let eligible = 0
  for (const row of rows) {
    const length = duration(row)
    const shift = shiftOf(row)
    if (length === null || shift === 'other') continue
    eligible++
    shifts += config[shift]
    if (new Date(`${row.date}T00:00:00Z`).getUTCDay() === 0) sunday += config.sunday
    if (config.overtimeAfter > 0) {
      overtimeSeconds += Math.max(0, length - config.breakMinutes * 60 - config.overtimeAfter * 3600)
    }
  }
  const overtime = Math.round(overtimeSeconds * config.overtimeRate / 3600)
  return { shifts, sunday, overtime, overtimeSeconds, eligible, allowance: config.allowance,
    bonus: config.bonus, deduction: config.deduction,
    total: shifts + sunday + overtime + config.allowance + config.bonus - config.deduction }
}
