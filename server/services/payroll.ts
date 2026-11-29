import type { PayrollSelection } from '../../shared/payrollGroups'
import { estimateMonthPay } from '../../shared/payrollGroups'

type StoredPlan = { groups?: PayrollSelection[] | null; dates?: string[]; groupSize?: number | null }

export function payrollSelections(plan: StoredPlan | null, pay: ReturnType<typeof estimateMonthPay>): PayrollSelection[] {
  if (plan?.groups) return plan.groups.map(({ number, dates }) => ({ number, dates: [...dates] }))
  if (!plan) return pay.start > pay.end ? [] : [{ number: 1, dates: pay.entries.filter((row) => row.checkIn || row.checkOut).map((row) => row.date) }]

  // Keep existing week numbers/statuses when reading legacy plans. On the next
  // edit these memberships are saved explicitly and the old size is removed.
  const dates = [...new Set(plan.dates ?? [])].sort()
  const size = plan.groupSize === 7 ? 7 : 3
  const groups: PayrollSelection[] = []
  for (let index = 0; index < dates.length; index += size) groups.push({ number: groups.length + 1, dates: dates.slice(index, index + size) })
  return groups.length ? groups : [{ number: 1, dates: [] }]
}
