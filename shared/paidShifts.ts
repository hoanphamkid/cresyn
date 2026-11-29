import { duration, estimateSalary, shiftOf, type Attendance, type SalarySettings } from './attendance.js'
import type { PaidShiftsSettings, ShiftRates } from './schemas.js'

export const paidShiftKinds = ['dayLong', 'dayStandard', 'nightLong', 'nightStandard', 'sundayDay', 'sundayNight'] as const
type PaidShiftKind = (typeof paidShiftKinds)[number]

export const paidShiftLabels: Record<PaidShiftKind, string> = {
  dayLong: 'Ca ngày dài', dayStandard: 'Ca ngày 8,67 giờ', nightLong: 'Ca đêm dài',
  nightStandard: 'Ca đêm 8,67 giờ', sundayDay: 'Chủ nhật ngày 11 giờ', sundayNight: 'Chủ nhật đêm 11 giờ',
}

export function classifyPaidShift(row: Attendance, breakMinutes: number): PaidShiftKind | null {
  const elapsed = duration(row)
  const shift = shiftOf(row)
  if (elapsed === null || shift === 'other') return null

  const afterBreak = elapsed - breakMinutes * 60
  const sunday = new Date(`${row.date}T00:00:00Z`).getUTCDay() === 0
  if (sunday) return afterBreak >= 11 * 3600 ? (shift === 'day' ? 'sundayDay' : 'sundayNight') : null
  if (afterBreak < (8 * 60 + 40) * 60) return null
  if (elapsed >= 12 * 3600) return shift === 'day' ? 'dayLong' : 'nightLong'
  return shift === 'day' ? 'dayStandard' : 'nightStandard'
}

export function estimateDailyRate(row: Attendance, breakMinutes: number, rates?: ShiftRates) {
  const kind = classifyPaidShift(row, breakMinutes)
  return { kind, amount: kind ? rates?.[kind] || null : null }
}

export function hasPaidShiftRates(rates: ShiftRates) {
  return paidShiftKinds.some((shift) => rates[shift] > 0)
}

export function estimateSalaryFromAttendance(rows: Attendance[], config: SalarySettings, rates?: ShiftRates) {
  if (!rates || !hasPaidShiftRates(rates)) return { ...estimateSalary(rows, config), basis: 'standard' as const }

  const extras = estimateSalary([], config)
  let shifts = 0
  let eligible = 0
  let unpriced = 0
  for (const row of rows) {
    const { amount } = estimateDailyRate(row, config.breakMinutes, rates)
    if (amount !== null) {
      shifts += amount
      eligible++
    } else if (row.checkIn || row.checkOut) {
      unpriced++
    }
  }
  return { ...extras, basis: 'shiftRates' as const, shifts, eligible, unpriced, total: extras.total + shifts }
}

export function totalPaidShifts({ rates, counts }: PaidShiftsSettings) {
  let count = 0
  let total = 0
  for (const shift of paidShiftKinds) {
    count += counts[shift]
    total += counts[shift] * rates[shift]
  }
  return { count, total }
}
