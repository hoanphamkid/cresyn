import type { PayrollSelection } from '../../shared/payrollGroups.js'
import { estimateMonthPay } from '../../shared/payrollGroups.js'
import { AttendanceRows, ManualAttendanceRows, PayrollPlans } from '../models/database.js'
import type { Owner } from '../providers/attendance.js'

type StoredPlan = { groups?: PayrollSelection[] | null; dates?: string[]; groupSize?: number | null }

export function payrollSelections(plan: StoredPlan | null, pay: ReturnType<typeof estimateMonthPay>): PayrollSelection[] {
  if (pay.start > pay.end) return []
  if (plan?.groups) return plan.groups.length
    ? plan.groups.map(({ number, dates }) => ({ number, dates: [...dates] })).sort((a, b) => a.number - b.number)
    : [{ number: 1, dates: [] }]
  if (!plan) return [{ number: 1, dates: pay.entries.filter((row) => row.checkIn || row.checkOut).map((row) => row.date) }]

  // Keep existing week numbers/statuses when reading legacy plans. On the next
  // edit these memberships are saved explicitly and the old size is removed.
  const dates = [...new Set(plan.dates ?? [])].sort()
  const size = plan.groupSize === 7 ? 7 : 3
  const groups: PayrollSelection[] = []
  for (let index = 0; index < dates.length; index += size) groups.push({ number: groups.length + 1, dates: dates.slice(index, index + size) })
  return groups.length ? groups : [{ number: 1, dates: [] }]
}

// Week numbers are presentation only: stored month/group keys keep dates and
// payment status attached to the same week when an earlier month is edited.
export async function precedingPayrollWeeks(owner: Owner, month: string, startDate?: string | null) {
  const startMonth = startDate?.slice(0, 7)
  if (startMonth && month <= startMonth) return 0
  const dateRange = { $lt: `${month}-01`, ...(startDate && { $gte: startDate }) }
  const punchFilter = { ...owner, date: dateRange, $or: [{ checkIn: { $type: 'string' as const } }, { checkOut: { $type: 'string' as const } }] }
  const [plans, dates, manualDates] = await Promise.all([
    PayrollPlans.find({ userId: owner.userId, month: { $lt: month, ...(startMonth && { $gte: startMonth }) } }).select('month groups dates groupSize').lean(),
    AttendanceRows.distinct('date', punchFilter), ManualAttendanceRows.distinct('date', punchFilter),
  ])
  const counts = new Map<string, number>()
  if (startMonth) counts.set(startMonth, 1)
  for (const date of [...dates, ...manualDates]) counts.set(date.slice(0, 7), 1)
  for (const plan of plans) {
    counts.set(plan.month, plan.groups ? Math.max(1, plan.groups.length)
      : Math.max(1, Math.ceil(new Set(plan.dates ?? []).size / (plan.groupSize === 7 ? 7 : 3))))
  }
  return [...counts.values()].reduce((sum, count) => sum + count, 0)
}
