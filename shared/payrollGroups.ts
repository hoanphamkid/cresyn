import { estimateSalary, monthRange, type Attendance, type Settings } from './attendance.js'
import { estimateDailyRate, estimateSalaryFromAttendance } from './paidShifts.js'

export type PayrollSelection = { number: number; dates: string[] }

export type PayrollGroup = {
  number: number
  total: number
  status?: 'received' | 'held'
  days: { date: string; amount: number | null }[]
}

export function estimateMonthPay(rows: Attendance[], month: string, settings: Settings) {
  const { from, to } = monthRange(month)
  const anchor = settings.payrollStartDate ?? from
  const start = anchor > from ? anchor : from
  const entries = rows.filter(({ date }) => date >= start && date <= to)
  const config = start > to ? { ...settings.salary, allowance: 0, bonus: 0, deduction: 0 } : settings.salary
  const estimate = estimateSalaryFromAttendance(entries, config, settings.paidShifts?.rates)
  return { estimate, anchor, start, end: to, entries }
}

export function groupPayrollDays(month: ReturnType<typeof estimateMonthPay>, settings: Settings, selections: PayrollSelection[]): PayrollGroup[] {
  const entries = new Map(month.entries.map((row) => [row.date, row]))
  const dates = [...new Set(selections.flatMap((group) => group.dates))].sort()
  const amounts = new Map<string, number | null>()
  let overtimeSeconds = 0
  let roundedOvertime = 0

  for (const date of dates) {
    const row = entries.get(date)
    let amount: number | null = null
    if (row && month.estimate.basis === 'shiftRates') {
      amount = estimateDailyRate(row, settings.salary.breakMinutes, settings.paidShifts?.rates).amount
    } else if (row) {
      const pay = estimateSalary([row], settings.salary)
      if (pay.eligible) {
        // Round cumulative overtime so daily allocations reconcile with the monthly total.
        overtimeSeconds += pay.overtimeSeconds
        const nextOvertime = Math.round(overtimeSeconds * settings.salary.overtimeRate / 3600)
        amount = pay.shifts + pay.sunday + nextOvertime - roundedOvertime
        roundedOvertime = nextOvertime
      }
    }

    amounts.set(date, amount)
  }
  return selections.map(({ number, dates }) => {
    const days = [...new Set(dates)].sort().map((date) => ({ date, amount: amounts.get(date) ?? null }))
    return { number, days, total: days.reduce((sum, day) => sum + (day.amount ?? 0), 0) }
  })
}
