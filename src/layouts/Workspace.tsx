import { Activity, CalendarDays, ChevronRight, House, Menu, Pencil, UserRound, Wallet, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router'
import { duration, missing, type AttendanceView } from '../../shared/attendance'
import { estimateDailyRate, paidShiftLabels } from '../../shared/paidShifts'
import { editableAttendanceFields, ManualAttendanceForm } from '../components/ManualAttendanceForm'
import { Brand, Empty, ErrorBlock, ShiftBadge, Skeleton } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import { Attendance as AttendancePage } from '../pages/Attendance'
import { Profile } from '../pages/Profile'
import type { AttendanceDay } from '../types'
import { hours, longDate, money } from '../utils/format'

const Dashboard = lazy(() => import('../pages/Dashboard'))
const Salary = lazy(() => import('../pages/Salary'))
const Statistics = lazy(() => import('../pages/Statistics'))

const items = [
  { path: '/', label: 'Trang chủ', icon: House }, { path: '/bang-cong', label: 'Bảng công', icon: CalendarDays },
  { path: '/tien-luong', label: 'Tiền lương', icon: Wallet }, { path: '/thong-ke', label: 'Thống kê', icon: Activity },
  { path: '/ca-nhan', label: 'Cá nhân', icon: UserRound },
]

function DateDialog({ date, employeeId, onClose }: AttendanceDay & { onClose: () => void }) {
  const { profile, settings, version, refresh } = useWork()
  const modal = useRef<HTMLDialogElement>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const query = employeeId ? `?${new URLSearchParams({ employeeId })}` : ''
  const { data, error } = useResource<{ row: AttendanceView | null }>(`/attendance/${date}${query}`, version)
  useEffect(() => { modal.current?.showModal() }, [])
  const row = data?.row
  const ownRow = row?.employeeId === profile.employeeId ? row : null
  const pay = ownRow && (!settings.payrollStartDate || date >= settings.payrollStartDate)
    ? estimateDailyRate(ownRow, settings.salary.breakMinutes, settings.paidShifts?.rates) : null
  const editable = editableAttendanceFields(row)
  const canEdit = !!data && editable.length > 0 && (!employeeId || employeeId === profile.employeeId)
  return <dialog className="dialog day-dialog" ref={modal} onClose={onClose} aria-labelledby="date-dialog-title">
    <div className="dialog-head"><span className="metric-icon tone-green"><CalendarDays size={20} /></span><button type="button" className="icon-btn" aria-label="Đóng chi tiết" autoFocus onClick={() => modal.current?.close()}><X size={20} /></button></div>
    <h2 id="date-dialog-title">{longDate(date)}</h2>
    {row && employeeId && <p>{row.fullName} · Mã {row.employeeId}</p>}
    {error ? <ErrorBlock error={error} retry={refresh} /> : !data ? <p role="status">Đang tải chi tiết…</p> : !row
      ? <Empty title="Chưa có dữ liệu ngày này" description="Cresyn Work chưa lưu bản ghi cho ngày đã chọn." link={false} />
      : <><div className="day-meta"><span>{row.weekday ?? '—'}</span><ShiftBadge row={row} /></div>
        <dl className="amount-list">{([['shiftCode', 'Mã ca'], ['checkIn', 'Giờ vào'], ['checkOut', 'Giờ ra']] as const).map(([field, label]) => <div key={field}>
          <dt>{label}</dt><dd>{row[field] ?? '—'}{row.manualFields?.includes(field) && <small className="manual-badge">Nhập tay</small>}</dd></div>)}
          <div><dt>Thời lượng</dt><dd>{hours(duration(row), true)}</dd></div><div><dt>Dữ liệu</dt><dd>{missing(row) ? 'Thiếu mốc giờ' : duration(row) === null ? 'Cần kiểm tra thứ tự giờ' : 'Có hai mốc giờ'}</dd></div></dl>
        {pay && <div className="day-pay"><div><span>Lương ca dự kiến</span><small>{!pay.kind ? 'Chưa xác định được mức ca từ giờ chấm công.' : pay.amount === null ? 'Chưa có đơn giá cho ca này.' : paidShiftLabels[pay.kind]}</small></div>
          <strong>{pay.amount === null ? '—' : money(pay.amount)}</strong></div>}</>}
    {canEdit && (editing ? <ManualAttendanceForm date={date} row={data.row} fields={editable} onCancel={() => setEditing(false)}
      onSaved={() => { setEditing(false); setSaved(true); refresh() }} />
      : <button className="btn btn-secondary manual-entry-trigger" onClick={() => { setSaved(false); setEditing(true) }}><Pencil size={16} aria-hidden="true" />{row?.manualFields?.length ? 'Sửa mục nhập tay' : 'Nhập tay'}</button>)}
    {saved && data && <p role="status">Đã lưu mục nhập tay.</p>}
  </dialog>
}

export function Workspace({ day, closeDay, notice, clearNotice }: { day: AttendanceDay | null; closeDay: () => void; notice: string; clearNotice: () => void }) {
  const { profile } = useWork()
  const location = useLocation()
  const active = items.find((item) => item.path === location.pathname) ?? items[0]
  const name = profile.fullName ?? 'Tài khoản cá nhân'
  const initials = profile.fullName?.split(/\s+/).slice(-2).map((part) => part[0]).join('')
  useEffect(() => { if (!location.hash) window.scrollTo(0, 0) }, [location.pathname, location.hash])
  return <div className="workspace">
    <aside className="sidebar"><Link to="/" aria-label="Cresyn Work · Trang chủ"><Brand /></Link>
      <div className="sidebar-main"><span className="nav-label">KHÔNG GIAN CÁ NHÂN</span><nav className="navigation" aria-label="Điều hướng chính">
        {items.map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end={path === '/'}><Icon size={20} strokeWidth={1.8} /><span>{label}</span></NavLink>)}
      </nav></div>
      <div className="sidebar-foot"><Link className="sidebar-user" to="/ca-nhan"><span className="avatar">{initials ?? <UserRound size={17} />}</span><span><b>{name}</b><small>NV {profile.employeeId}</small></span><ChevronRight size={16} /></Link><p>Ứng dụng cá nhân độc lập</p></div>
    </aside>
    <div className="work-main"><header className="topbar"><div className="desktop-crumb"><Menu size={17} /><span>Cresyn Work</span><ChevronRight size={14} /><b>{active.label}</b></div><Link className="mobile-brand" to="/"><Brand /></Link>
      <Link className="header-user" to="/ca-nhan" aria-label="Thông tin tài khoản"><span className="avatar">{initials ?? <UserRound size={17} />}</span></Link></header>
      <main className="content" key={location.pathname}><Suspense fallback={<Skeleton />}>
        <Routes><Route index element={<Dashboard />} /><Route path="/bang-cong" element={<AttendancePage />} /><Route path="/tien-luong" element={<Salary />} /><Route path="/thong-ke" element={<Statistics />} /><Route path="/ca-nhan" element={<Profile />} />
          <Route path="*" element={<Empty title="Không tìm thấy trang" description="Chọn mục khác trong thanh điều hướng." link={false} />} /></Routes>
      </Suspense></main>
    </div>
    {day && <DateDialog key={`${day.date}:${day.employeeId ?? ''}`} {...day} onClose={closeDay} />}
    {notice && <div className="toast" role="status">{notice}<button type="button" className="icon-btn" onClick={clearNotice} aria-label="Đóng thông báo"><X size={17} /></button></div>}
  </div>
}

