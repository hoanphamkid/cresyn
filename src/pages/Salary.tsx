import { CircleHelp, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hasPaidShiftRates, paidShiftKinds, paidShiftLabels } from '../../shared/paidShifts'
import type { SalarySettings, ShiftRates } from '../../shared/schemas'
import { ErrorBlock, MonthControl, PageTitle, Skeleton } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import { api } from '../services/api'
import type { Salary as SalaryData } from '../types'
import { hours, longDate, money, shortDate } from '../utils/format'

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
  const [draft, setDraft] = useState(settings.salary)
  const [rateDraft, setRateDraft] = useState(settings.paidShifts?.rates ?? emptyRates)
  const [startDate, setStartDate] = useState(settings.payrollStartDate ?? '')
  const [showSettings, setShowSettings] = useState(false)
  const [message, setMessage] = useState('')
  const [validation, setValidation] = useState('')
  const [saving, setSaving] = useState(false)
  const [statusOverrides, setStatusOverrides] = useState<Record<number, 'received' | 'held'>>({})
  const [statusSaving, setStatusSaving] = useState<number | null>(null)
  const [editingGroup, setEditingGroup] = useState<number | null>(null)
  const [dateDrafts, setDateDrafts] = useState<Record<number, string[]>>({})
  const [groupSize, setGroupSize] = useState<3 | 7>(3)
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [showDatePicker, setShowDatePicker] = useState(false)
  useEffect(() => setDraft(settings.salary), [settings.salary])
  useEffect(() => setRateDraft(settings.paidShifts?.rates ?? emptyRates), [settings.paidShifts])
  useEffect(() => setStartDate(settings.payrollStartDate ?? ''), [settings.payrollStartDate])
  useEffect(() => setStatusOverrides({}), [month])
  useEffect(() => { setEditingGroup(null); setDateDrafts({}) }, [month])
  useEffect(() => { if (data) { setGroupSize(data.groupSize); setSelectedDates(data.selectedDates) } }, [data])
  const estimate = data?.estimate
  const byShift = estimate?.basis === 'shiftRates'
  const startMonth = settings.payrollStartDate?.slice(0, 7)
  const saveGroupDates = async (groupNumber: number) => {
    const dates = dateDrafts[groupNumber]
    if (!dates?.length) return
    setStatusSaving(groupNumber)
    try { await api('/salary/status', { method: 'PUT', data: { month, groupNumber, status: statusOverrides[groupNumber] ?? data?.groups.find((group) => group.number === groupNumber)?.status ?? 'held', dates } }); setEditingGroup(null) }
    finally { setStatusSaving(null) }
  }
  const savePlan = async () => { await api('/salary/plan', { method: 'PUT', data: { month, groupSize, dates: selectedDates } }); setShowDatePicker(false); refresh() }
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
      <div className="section-head"><div><h2 id="payroll-groups-title">Lương theo nhóm {groupSize} ngày</h2>
        {settings.payrollStartDate && <p>Bắt đầu tính từ {longDate(settings.payrollStartDate)}</p>}</div>
        {startMonth && startMonth !== month && <button className="text-btn" onClick={() => setMonth(startMonth)}>Về tháng bắt đầu</button>}
      </div>
      <div className="payroll-plan-controls"><span>Chia mỗi nhóm</span><button type="button" className={groupSize === 3 ? 'selected' : ''} onClick={() => setGroupSize(3)}>3 ngày</button><button type="button" className={groupSize === 7 ? 'selected' : ''} onClick={() => setGroupSize(7)}>7 ngày</button><button type="button" className="btn btn-secondary" onClick={() => setShowDatePicker(!showDatePicker)}>{showDatePicker ? 'Ẩn ngày công' : 'Chọn ngày công'}</button><button type="button" className="btn btn-primary" onClick={() => void savePlan()}>Lưu thay đổi</button></div>
      <p className="payroll-plan-summary"><strong>{selectedDates.length}</strong> ngày đã chọn · mỗi nhóm {groupSize} ngày</p>
      {showDatePicker && <div className="payroll-date-picker"><div className="payroll-date-picker-head"><p>Chỉ tích những ngày muốn tính lương. Bỏ ngày nghỉ và tích ngày làm bù.</p><div><button type="button" className="text-btn" onClick={() => setSelectedDates(data.availableDates)}>Chọn tất cả</button><button type="button" className="text-btn" onClick={() => setSelectedDates([])}>Bỏ chọn</button></div></div><div>{data.availableDates.map((date) => <label key={date}><input type="checkbox" checked={selectedDates.includes(date)} onChange={(event) => setSelectedDates((current) => event.target.checked ? [...current, date].sort() : current.filter((item) => item !== date))} /><span>{shortDate(date)}</span></label>)}</div></div>}
      {data.groups.length ? <div className="payroll-groups">{data.groups.map((group) => { const status = statusOverrides[group.number] ?? group.status ?? 'held'; const nextStatus = status === 'received' ? 'held' : 'received'; return <article key={group.number} className={`payroll-group payroll-${status}`}>
        <header><div><h3>Tuần {group.number}</h3><button type="button" className="payroll-edit-days" onClick={() => { setEditingGroup(editingGroup === group.number ? null : group.number); setDateDrafts((current) => ({ ...current, [group.number]: group.days.map((day) => day.date) })) }}>{editingGroup === group.number ? 'Hủy' : 'Đổi ngày'}</button><button type="button" className={`payroll-status payroll-status-${status}`} disabled={statusSaving === group.number}
          onClick={() => { setStatusSaving(group.number); void api('/salary/status', { method: 'PUT', data: { month, groupNumber: group.number, status: nextStatus } }).then(() => setStatusOverrides((current) => ({ ...current, [group.number]: nextStatus }))).catch(() => undefined).finally(() => setStatusSaving(null)) }}>
          {status === 'received' ? 'Đã nhận' : 'Đang giữ lương'}</button></div><strong>{money(group.total)}</strong></header>
        <ul>{group.days.map(({ date, amount }, index) => <li key={`${group.number}-${index}`}>{editingGroup === group.number ? <input className="payroll-date-input" type="date" value={dateDrafts[group.number]?.[index] ?? date} onChange={(event) => setDateDrafts((current) => ({ ...current, [group.number]: (current[group.number] ?? group.days.map((day) => day.date)).map((item, itemIndex) => itemIndex === index ? event.target.value : item) }))} /> : <time dateTime={date}>Ngày {shortDate(date)}</time>}
          {amount === null ? <span aria-label="Chưa có lương dự kiến">—</span> : <strong>{money(amount)}</strong>}</li>)}</ul>
        {editingGroup === group.number && <button type="button" className="btn btn-primary payroll-save-days" disabled={statusSaving === group.number} onClick={() => void saveGroupDates(group.number)}>{statusSaving === group.number ? 'Đang lưu' : 'Lưu ngày'}</button>}
      </article>})}</div> : <p className="muted">Tháng này nằm trước ngày bắt đầu tính lương.</p>}
    </section></>}
  </>
}
