import type { Attendance, ManualAttendanceEntry, SalarySettings, Settings, summarize } from '../../shared/attendance'
import type { estimateSalaryFromAttendance } from '../../shared/paidShifts'
import type { PayrollGroup } from '../../shared/payrollGroups'

export type Profile = { email: string; employeeId: string; fullName: string | null; latestDate: string | null }
export type AttendanceEmployee = Pick<Profile, 'employeeId' | 'fullName'>
export type AttendanceDay = { date: string; employeeId?: string }
export type SyncLog = { source: 'import' | 'live'; status: 'success' | 'unavailable'; count: number; time: string }
export type Sync = {
  enabled: boolean; status: 'disabled' | 'ready' | 'success' | 'unavailable'; active: boolean; autoSync: boolean
  lastSuccess: string | null; lastImport: string | null; lastAttempt: string | null; retryAfter: string | null; logs: SyncLog[]
}
export type SyncResult = { outcome: 'success' | 'waiting' | 'disabled' | 'unavailable'; sync: Sync }
export type Summary = ReturnType<typeof summarize>
export type Estimate = ReturnType<typeof estimateSalaryFromAttendance>
type Punch = { date: string; time: string | null }
export type Dashboard = { rows: Attendance[]; summary: Summary; salary: Estimate; sync: Sync; latest: { checkIn: Punch | null; checkOut: Punch | null }; current: Attendance | null }
export type Monthly = Summary & { month: string; salary: number | null }
export type Statistics = { months: Monthly[]; sync: Sync }
export type Salary = { estimate: Estimate; config: SalarySettings; groupSize: 3 | 7; selectedDates: string[]; availableDates: string[]; groups: PayrollGroup[] }
export type PersonalExport = { account: Pick<Profile, 'email' | 'employeeId'>; attendance: Attendance[]; manualAttendance: ManualAttendanceEntry[]; settings: Settings; history: SyncLog[] }
