import { estimateSalary, monthRange, type Attendance, type Settings } from './attendance'
import { estimateDailyRate, estimateSalaryFromAttendance } from './paidShifts'

const dayMs = 86_400_000
const groupSize = 3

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

const dayTime = (date: string) => Date.parse(`${date}T00:00:00Z`)

export function groupPayrollDays(month: ReturnType<typeof estimateMonthPay>, settings: Settings, selectedDates?: string[], configuredSize = 3): PayrollGroup[] {
  const entries = new Map(month.entries.map((row) => [row.date, row]))
  const anchor = dayTime(month.anchor)
  const end = dayTime(month.end)
  const groupSizeDays = configuredSize === 7 ? 7 : 3
  const customDates = Boolean(selectedDates?.length)
  const dates = customDates ? selectedDates!.filter((date) => date >= month.start && date <= month.end).sort() : Array.from({ length: Math.max(0, Math.floor((end - dayTime(month.start)) / dayMs) + 1) }, (_, index) => new Date(dayTime(month.start) + index * dayMs).toISOString().slice(0, 10))
  const groups: PayrollGroup[] = []
  let overtimeSeconds = 0
  let roundedOvertime = 0

  for (let index = 0; index < dates.length; index += 1) {
    const date = dates[index]
    const time = dayTime(date)
    const number = customDates ? Math.floor(index / groupSizeDays) + 1 : Math.floor((time - anchor) / (groupSizeDays * dayMs)) + 1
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

    let group = groups.at(-1)
    if (group?.number !== number) {
      group = { number, total: 0, days: [] }
      groups.push(group)
    }
    group.days.push({ date, amount })
    group.total += amount ?? 0
  }
  return groups
}
