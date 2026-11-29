import { CalendarDays, List, Search, SlidersHorizontal, UserRound } from 'lucide-react'
import { useState } from 'react'
import { duration, estimateSalary, missing, monthRange, shiftOf, type Attendance as Row } from '../../shared/attendance'
import { estimateDailyRate } from '../../shared/paidShifts'
import { EmployeePicker } from '../components/EmployeePicker'
import { AttendanceList, Empty, ErrorBlock, MonthControl, PageTitle, Skeleton } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import type { AttendanceEmployee } from '../types'
import { hours, longDate, money, shiftName, time } from '../utils/format'

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const legend = [['day', 'Ca ngày'], ['night', 'Ca đêm'], ['missing', 'Thiếu dữ liệu'], ['empty', 'Chưa có dữ liệu']]

function Calendar({ month, rows, matches, salary, paidShifts, onSelect }: { month: string; rows: Row[]; matches: Row[]; salary: Parameters<typeof estimateSalary>[1]; paidShifts?: { rates: Parameters<typeof estimateDailyRate>[2] }; onSelect: (date: string) => void }) {
  const start = new Date(`${month}-01T00:00:00Z`)
  const offset = (start.getUTCDay() + 6) % 7
  const days = Number(monthRange(month).to.slice(8))
  const lookup = new Map(rows.map((row) => [row.date, row]))
  const visible = new Set(matches.map((row) => row.date))
  return <section className="panel padded calendar-panel">
    <div className="calendar-legend">{legend.map(([key, label]) => <span key={key}><i className={`calendar-${key}`} />{label}</span>)}</div>
    <div className="calendar-grid">{weekdays.map((label) => <div key={label} className="weekday">{label}</div>)}
      {Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}
      {Array.from({ length: days }, (_, index) => {
        const date = `${month}-${String(index + 1).padStart(2, '0')}`
        const row = lookup.get(date)
        const hidden = !!row && !visible.has(date)
        const status = hidden ? 'filtered' : row ? missing(row) ? 'missing' : shiftOf(row) : 'empty'
        const label = hidden ? 'Ẩn bởi bộ lọc' : !row ? 'Chưa có dữ liệu' : status === 'missing' ? 'Thiếu dữ liệu' : shiftName(row)
        const seconds = row ? duration(row) : null
        const pay = row && !missing(row) ? (paidShifts?.rates ? estimateDailyRate(row, salary.breakMinutes, paidShifts.rates).amount : estimateSalary([row], { ...salary, allowance: 0, bonus: 0, deduction: 0 }).total) : null
        return <button key={date} className={`calendar-cell calendar-${status}`} onClick={() => onSelect(date)} aria-label={`${longDate(date)}, ${label}`} disabled={hidden}>
          <strong>{index + 1}</strong><span>{label}</span>{row && !hidden && <><small><time>{time(row.checkIn)}</time><i aria-hidden="true">–</i><time>{time(row.checkOut)}</time></small><small className="calendar-detail"><b>{seconds === null ? '—' : hours(seconds, true)}</b><b>{pay === null ? '—' : money(pay)}</b></small></>}
        </button>
      })}
    </div>
  </section>
}

export function Attendance() {
  const { profile, month, setMonth, version, refresh, selectDay, settings } = useWork()
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [filter, setFilter] = useState('all')
  const [employee, setEmployee] = useState<AttendanceEmployee | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [rangeOpen, setRangeOpen] = useState(false)
  const [draft, setDraft] = useState(() => monthRange(month))
  const [range, setRange] = useState<{ from: string; to: string } | null>(null)
  const query = new URLSearchParams(range ?? { month })
  if (employee) query.set('employeeId', employee.employeeId)
  const { data, error } = useResource<{ rows: Row[] }>(`/attendance?${query}`, version)
  const rows = data?.rows.filter((row) => filter === 'all' || (filter === 'missing' ? missing(row) : shiftOf(row) === filter)) ?? []
  const openDay = (date: string) => selectDay(date, employee?.employeeId)
  return <><PageTitle title="Bảng công" description="Xem giờ vào, giờ ra và các mốc chấm công còn thiếu.">
    <MonthControl month={month} onChange={(value) => { setMonth(value); setRange(null) }} />
  </PageTitle>
    <section className="panel employee-filter" aria-label="Bộ lọc nhân viên">
      <span className="metric-icon tone-green"><UserRound size={19} aria-hidden="true" /></span>
      <div><strong>{employee ? employee.fullName ?? 'Nhân viên' : 'Bảng công của tôi'}</strong><small>Mã {employee?.employeeId ?? profile.employeeId}</small></div>
      <button className="btn btn-secondary" aria-haspopup="dialog" onClick={() => setPickerOpen(true)}><Search size={16} aria-hidden="true" /> Tra mã nhân viên</button>
      {pickerOpen && <EmployeePicker selectedId={employee?.employeeId ?? profile.employeeId} onClose={() => setPickerOpen(false)}
        onSelect={(value) => setEmployee(value.employeeId === profile.employeeId ? null : value)} />}
    </section>
    <div className="attendance-toolbar"><div className="segmented" aria-label="Kiểu hiển thị"><button className={view === 'calendar' && !range ? 'selected' : ''} onClick={() => { setRange(null); setView('calendar') }}><CalendarDays size={16} /> Lịch</button><button className={view === 'list' || range ? 'selected' : ''} onClick={() => setView('list')}><List size={16} /> Danh sách</button></div>
      <div className="toolbar-actions"><label className="sr-only" htmlFor="shift-filter">Lọc ca</label><select id="shift-filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">Tất cả ca</option><option value="day">Ca ngày</option><option value="night">Ca đêm</option><option value="missing">Thiếu dữ liệu</option></select>
        <button className="btn btn-secondary" aria-expanded={rangeOpen} onClick={() => { if (!rangeOpen) setDraft(range ?? monthRange(month)); setRangeOpen(!rangeOpen) }}><SlidersHorizontal size={16} /> Khoảng ngày</button></div></div>
    {rangeOpen && <form className="panel padded range-form" onSubmit={(event) => { event.preventDefault(); setRange(draft); setView('list'); setRangeOpen(false) }}>
      <label>Từ ngày<input type="date" value={draft.from} max={draft.to} required onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
      <label>Đến ngày<input type="date" value={draft.to} min={draft.from} required onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
      <button className="btn btn-primary">Áp dụng</button></form>}
    {range && <p className="filter-label">Từ {longDate(range.from)} đến {longDate(range.to)} <button className="text-btn" onClick={() => setRange(null)}>Bỏ lọc</button></p>}
    {error ? <><ErrorBlock error={error} retry={refresh} />{employee && <button className="text-btn" onClick={() => setEmployee(null)}>Về bảng công của tôi</button>}</>
      : !data ? <Skeleton /> : view === 'calendar' && !range
        ? <Calendar month={month} rows={data.rows} matches={rows} salary={settings.salary} paidShifts={settings.paidShifts && 'rates' in settings.paidShifts ? settings.paidShifts : undefined} onSelect={openDay} />
        : <section className="panel padded">{rows.length ? <AttendanceList rows={[...rows].reverse()} onSelect={openDay} /> : <Empty title="Không có bản ghi phù hợp" description="Thử chọn tháng hoặc bộ lọc khác." link={!employee && !data.rows.length} />}</section>}
  </>
}
