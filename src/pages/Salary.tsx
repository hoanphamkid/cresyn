import { Check, CircleHelp, Pencil, Plus, Wallet, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hasPaidShiftRates, paidShiftKinds, paidShiftLabels } from '../../shared/paidShifts'
import type { SalarySettings, ShiftRates } from '../../shared/schemas'
import { ErrorBlock, MonthControl, PageTitle, Skeleton } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import { api } from '../services/api'
import type { Salary as SalaryData } from '../types'
import { hours, longDate, money, shortDate } from '../utils/format'
import { monthRange, missing, shiftOf, type Attendance as AttendanceRow } from '../../shared/attendance'

function PayrollDatePicker({ month, rows, selected, locked, groupNumber, startDate, saving, error, onChange, onConfirm, onClose }: {
  month: string; rows: AttendanceRow[]; selected: string[]; locked: string[]; groupNumber: number; startDate?: string | null;
  saving: boolean; error: string; onChange: (dates: string[]) => void; onConfirm: () => void; onClose: () => void;
}) {
  const start = new Date(`${month}-01T00:00:00Z`)
  const offset = (start.getUTCDay() + 6) % 7
  const days = Number(monthRange(month).to.slice(8))
  const lookup = new Map(rows.map((row) => [row.date, row]))
  const picked = new Set(selected)
  const lockedDates = new Set(locked)
  return <div className="payroll-picker-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="payroll-picker panel" role="dialog" aria-modal="true" aria-labelledby="payroll-picker-title">
      <header><div><h2 id="payroll-picker-title">Chọn ngày cho Tuần {groupNumber}</h2><p>Tất cả ngày được chọn sẽ nằm trong tuần này.</p><p>Ngày tô tối đã thuộc tuần trước hoặc trước ngày bắt đầu.</p></div><button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Đóng"><X size={18} /></button></header>
      <div className="payroll-picker-grid">{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((day) => <strong key={day}>{day}</strong>)}
        {Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}
        {Array.from({ length: days }, (_, index) => {
          const date = `${month}-${String(index + 1).padStart(2, '0')}`
          const row = lookup.get(date)
          const active = picked.has(date)
          const isLocked = lockedDates.has(date) || !!startDate && date < startDate
          return <button type="button" key={date} aria-label={`Ngày ${longDate(date)}`} aria-pressed={active} disabled={saving || (!row && !active) || isLocked} className={`payroll-picker-day ${active ? 'selected' : ''} ${isLocked ? 'locked' : ''} ${row ? `calendar-${missing(row) ? 'missing' : shiftOf(row)}` : 'empty'}`} onClick={() => onChange(active ? selected.filter((item) => item !== date) : [...selected, date].sort())}>
            <b>{index + 1}</b><span>{row ? missing(row) ? 'Thiếu dữ liệu' : shiftOf(row) === 'night' ? 'Ca đêm' : 'Ca ngày' : 'Chưa có dữ liệu'}</span>{active && <Check size={14} />}
          </button>
        })}
      </div>
      {error && <ErrorBlock error={error} />}
      <footer><span>{selected.length} ngày đã chọn <button type="button" className="text-btn" disabled={saving || !selected.length} onClick={() => onChange([])}>Bỏ chọn tất cả</button></span><button type="button" className="btn btn-primary" disabled={saving} onClick={onConfirm}>{saving ? 'Đang lưu…' : 'Xác nhận ngày'}</button></footer>
    </section>
  </div>
}

const fields: { key: keyof SalarySettings; label: string; unit: string; max: number; step?: string; standardOnly?: boolean }[] = [
  { key: 'day', label: 'Tiền ca ngày', unit: '₫ / ca', max: 100_000_000, standardOnly: true },
  { key: 'night', label: 'Tiền ca đêm', unit: '₫ / ca', max: 100_000_000, standardOnly: true },
  { key: 'sunday', label: 'Tiền cộng thêm Chủ nhật', unit: '₫ / ca', max: 100_000_000, standardOnly: true },
  { key: 'overtimeRate', label: 'Tiền tăng ca', unit: '₫ / giờ', max: 100_000_000, standardOnly: true },
  { key: 'overtimeAfter', label: 'Tính tăng ca sau', unit: 'giờ / ca', max: 24, step: 'any', standardOnly: true },
  { key: 'breakMinutes', label: 'Thời gian nghỉ', unit: 'phút / ca', max: 720 },
  { key: 'allowance', label: 'Phụ cấp', unit: '₫ / tháng', max: 100_000_000 },
  { key: 'bonus', label: 'Tiền thưởng', unit: '₫ / tháng', max: 100_000_000 },
  { key: 'deduction', label: 'Khấu trừ', unit: '₫ / tháng', max: 100_000_000 },
]
const emptyRates: ShiftRates = { dayLong: 0, dayStandard: 0, nightLong: 0, nightStandard: 0, sundayDay: 0, sundayNight: 0 }

export default function Salary() {
  const { version, month, setMonth, settings, saveSettings, refresh } = useWork()
  const { data, error } = useResource<SalaryData>(`/salary?month=${month}`, version)
  const { data: attendanceData, error: attendanceError } = useResource<{ rows: AttendanceRow[] }>(`/attendance?month=${month}`, version)
  const [draft, setDraft] = useState(settings.salary)
  const [rateDraft, setRateDraft] = useState(settings.paidShifts?.rates ?? emptyRates)
  const [startDate, setStartDate] = useState(settings.payrollStartDate ?? '')
  const [showSettings, setShowSettings] = useState(false)
  const [message, setMessage] = useState('')
  const [validation, setValidation] = useState('')
  const [saving, setSaving] = useState(false)
  const [statusOverrides, setStatusOverrides] = useState<Record<number, 'received' | 'held'>>({})
  const [statusSaving, setStatusSaving] = useState<number | null>(null)
  const [pickerGroup, setPickerGroup] = useState<number | null>(null)
  const [pickerDates, setPickerDates] = useState<string[]>([])
  const [pickerSaving, setPickerSaving] = useState(false)
  const [pickerError, setPickerError] = useState('')
  const [statusError, setStatusError] = useState('')
  useEffect(() => setDraft(settings.salary), [settings.salary])
  useEffect(() => setRateDraft(settings.paidShifts?.rates ?? emptyRates), [settings.paidShifts])
  useEffect(() => setStartDate(settings.payrollStartDate ?? ''), [settings.payrollStartDate])
  useEffect(() => setStatusOverrides({}), [month])
  useEffect(() => { setPickerGroup(null); setPickerDates([]); setPickerError(''); setStatusError('') }, [month])
  const estimate = data?.estimate
  const byShift = estimate?.basis === 'shiftRates'
  const startMonth = settings.payrollStartDate?.slice(0, 7)
  const pickerWeekNumber = data?.groups.find((group) => group.number === pickerGroup)?.weekNumber ?? data?.nextWeekNumber ?? 1
  const openPicker = (groupNumber: number) => { const group = data?.groups.find((item) => item.number === groupNumber); setPickerError(''); setPickerGroup(groupNumber); setPickerDates(group?.days.map((day) => day.date) ?? []) }
  const confirmPicker = async () => {
    if (!data || pickerGroup === null) return
    setPickerSaving(true); setPickerError('')
    try {
      await api('/salary/plan', { method: 'PUT', data: { month, groupNumber: pickerGroup, dates: pickerDates } })
      setPickerGroup(null); refresh()
    } catch (error) { setPickerError((error as Error).message) }
    finally { setPickerSaving(false) }
  }
  return <><PageTitle title="Tiền lương" description="Ước tính thu nhập từ các ca chấm công trong tháng."><MonthControl month={month} onChange={setMonth} /></PageTitle>
    {error ? <ErrorBlock error={error} retry={refresh} /> : !data || !estimate ? <Skeleton /> : <><section className="panel padded salary-result">
      <span className="metric-icon tone-green"><Wallet size={21} /></span><h2>Lương dự kiến</h2><strong className="total-pay">{money(estimate.total)}</strong>
      <dl className="amount-list">
        <div><dt>Tiền {estimate.eligible} ca {byShift ? 'tính được' : 'có đủ mốc giờ'}</dt><dd>{money(estimate.shifts)}</dd></div>
        {estimate.sunday > 0 && <div><dt>Tiền cộng thêm Chủ nhật</dt><dd>{money(estimate.sunday)}</dd></div>}
        {estimate.overtime > 0 && <div><dt>Tăng ca · {hours(estimate.overtimeSeconds)}</dt><dd>{money(estimate.overtime)}</dd></div>}
        {estimate.allowance > 0 && <div><dt>Phụ cấp</dt><dd>{money(estimate.allowance)}</dd></div>}
        {estimate.bonus > 0 && <div><dt>Thưởng</dt><dd>{money(estimate.bonus)}</dd></div>}
        {estimate.deduction > 0 && <div><dt>Khấu trừ</dt><dd>−{money(estimate.deduction)}</dd></div>}
      </dl>
      {estimate.basis === 'shiftRates' && estimate.unpriced > 0 && <p>{estimate.unpriced} ca có chấm công chưa tính được theo đơn giá.</p>}
      <button className="text-btn salary-settings-trigger" onClick={() => setShowSettings(!showSettings)} aria-controls="cach-tinh" aria-expanded={showSettings}>Cách tính lương</button>
      {showSettings && <form className="salary-settings" id="cach-tinh" onSubmit={async (event) => {
          event.preventDefault(); setMessage(''); setValidation('')
          setSaving(true)
          const paidShifts = settings.paidShifts || hasPaidShiftRates(rateDraft) ? { ...settings.paidShifts, rates: rateDraft } : undefined
          try { await saveSettings({ ...settings, salary: draft, paidShifts, payrollStartDate: startDate || null }); setMessage('Đã lưu cách tính lương.') }
          catch (error) { setValidation((error as Error).message) }
          finally { setSaving(false) }
        }}>
        <label className="salary-start-date">Ngày bắt đầu tính lương<input type="date" min="1901-01-01" max="9998-12-31"
          value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <h3>Đơn giá theo loại ca</h3>
        <div className="form-grid">{paidShiftKinds.map((key) => <label key={key}>{paidShiftLabels[key]}<div className="unit-field">
          <input type="number" inputMode="numeric" min="0" max="100000000" step="1" value={Number.isNaN(rateDraft[key]) ? '' : rateDraft[key]} required
            onChange={(event) => setRateDraft({ ...rateDraft, [key]: event.target.valueAsNumber })} /><span>₫ / ca</span></div></label>)}</div>
        <h3>{byShift ? 'Thời gian nghỉ và các khoản điều chỉnh' : 'Mức chung và các khoản điều chỉnh'}</h3>
        <div className="form-grid">{fields.filter((field) => !byShift || !field.standardOnly).map(({ key, label, unit, max, step }) => <label key={key}>{label}
          <div className="unit-field"><input type="number" inputMode={step ? 'decimal' : 'numeric'} min="0" max={max} step={step ?? '1'} value={Number.isNaN(draft[key]) ? '' : draft[key]} required
            onChange={(event) => setDraft({ ...draft, [key]: event.target.valueAsNumber })} /><span>{unit}</span></div></label>)}</div>
        <div className="notice"><CircleHelp size={18} /><span>Khi có đơn giá theo loại ca, app cộng tiền từng ca theo giờ chấm công. Mức Chủ nhật là đơn giá trọn ca.</span></div>
        <div className="form-foot"><button className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu' : 'Lưu cấu hình'}</button>{message && <span role="status">{message}</span>}</div>
        {validation && <ErrorBlock error={validation} />}
      </form>}
    </section>
    <section className="panel padded" aria-labelledby="payroll-groups-title">
      <div className="section-head"><div><h2 id="payroll-groups-title">Lương theo tuần</h2>
        {settings.payrollStartDate && <p>Bắt đầu tính từ {longDate(settings.payrollStartDate)}</p>}</div>
        {startMonth && startMonth !== month && <button className="text-btn" onClick={() => setMonth(startMonth)}>Về tháng bắt đầu</button>}
      </div>
      <p className="payroll-plan-summary">Tuần được đánh số liên tiếp qua các tháng. Bấm bút để chọn ngày, kể cả khi tuần đang trống.</p>
      {attendanceError && <ErrorBlock error={attendanceError} retry={refresh} />}
      {statusError && <ErrorBlock error={statusError} />}
      {data.groups.length ? <div className="payroll-groups">{data.groups.map((group) => { const status = statusOverrides[group.number] ?? group.status ?? 'held'; const nextStatus = status === 'received' ? 'held' : 'received'; return <article key={group.number} className={`payroll-group payroll-${status}`}>
        <header><div><h3>Tuần {group.weekNumber}</h3><button type="button" className={`payroll-status payroll-status-${status}`} disabled={statusSaving !== null}
          onClick={() => { setStatusError(''); setStatusSaving(group.number); void api('/salary/status', { method: 'PUT', data: { month, groupNumber: group.number, status: nextStatus } }).then(() => setStatusOverrides((current) => ({ ...current, [group.number]: nextStatus }))).catch((error: Error) => setStatusError(error.message)).finally(() => setStatusSaving(null)) }}>
          {status === 'received' ? 'Đã nhận' : 'Đang giữ lương'}</button></div><button type="button" className="payroll-edit-days" disabled={!attendanceData} onClick={() => openPicker(group.number)} aria-label={`Chỉnh ngày Tuần ${group.weekNumber}`}><Pencil size={16} /></button><strong>{money(group.total)}</strong></header>
        <p className="payroll-plan-summary">{group.days.length ? `${group.days.length} ngày đã chọn` : 'Chưa chọn ngày công. Bấm bút để thêm ngày.'}</p>
        <ul>{group.days.map(({ date, amount }, index) => <li key={`${group.number}-${index}`}><time dateTime={date}>Ngày {shortDate(date)}</time>
          {amount === null ? <span aria-label="Chưa có lương dự kiến">—</span> : <strong>{money(amount)}</strong>}</li>)}</ul>
      </article>})}</div> : <p className="muted">Tháng này nằm trước ngày bắt đầu tính lương.</p>}
      {(!settings.payrollStartDate || month >= settings.payrollStartDate.slice(0, 7)) && <button type="button" className="btn btn-secondary payroll-add-week" disabled={!attendanceData} onClick={() => openPicker(Math.max(0, ...data.groups.map((group) => group.number)) + 1)}><Plus size={16} />Thêm tuần</button>}
      {pickerGroup !== null && attendanceData && <PayrollDatePicker month={month} rows={attendanceData.rows} selected={pickerDates} locked={data.groups.filter((group) => group.number < pickerGroup).flatMap((group) => group.days.map((day) => day.date))} groupNumber={pickerWeekNumber} startDate={settings.payrollStartDate} saving={pickerSaving} error={pickerError} onChange={setPickerDates} onConfirm={() => void confirmPicker()} onClose={() => { if (!pickerSaving) setPickerGroup(null) }} />}
    </section></>}
  </>
}
