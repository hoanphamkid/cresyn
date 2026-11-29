import { CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CloudOff, Database, RefreshCw, Sun, Moon, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { addMonths, missing, shiftOf, type Attendance } from '../../shared/attendance'
import type { Sync, SyncLog } from '../types'
import { monthLabel, number, shortDate, shiftName, stamp, time } from '../utils/format'

export function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><span>Cresyn <b>Work</b></span></div>
}

export function MonthControl({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  return <div className="month-control">
    <button type="button" className="icon-btn" aria-label="Tháng trước" disabled={month <= '1901-01'} onClick={() => onChange(addMonths(month, -1))}><ChevronLeft size={17} /></button>
    <label className="month-label"><CalendarDays size={15} /><span>{monthLabel(month)}</span><input type="month" aria-label="Chọn tháng" min="1901-01" max="9998-12" value={month}
      onChange={(event) => event.target.validity.valid && event.target.value && onChange(event.target.value)} /></label>
    <button type="button" className="icon-btn" aria-label="Tháng sau" disabled={month >= '9998-12'} onClick={() => onChange(addMonths(month, 1))}><ChevronRight size={17} /></button>
  </div>
}

export function PageTitle({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{children && <div className="page-actions">{children}</div>}</div>
}

export function ErrorBlock({ error, retry }: { error: string; retry?: () => void }) {
  return <div className="notice notice-error" role="alert"><CircleAlert size={19} /><span>{error}</span>{retry && <button className="text-btn" onClick={retry}>Thử lại</button>}</div>
}

export function Skeleton() {
  return <div className="skeleton-group" role="status" aria-label="Đang tải" aria-busy="true"><div /><div /><div /><div /><div /><div /></div>
}

export function Empty({ title = 'Chưa có dữ liệu chấm công', description = 'Nhập tệp JSON từ Cresyn để xem bảng công cá nhân.', link = true }: { title?: string; description?: string; link?: boolean }) {
  return <div className="empty"><span className="empty-icon"><CalendarDays size={23} /></span><strong>{title}</strong><p>{description}</p>{link && <Link className="btn btn-secondary" to="/ca-nhan#nhap-du-lieu">Nhập dữ liệu</Link>}</div>
}

export function Metrics({ label, value, note, icon: Icon, tone = 'green' }: { label: string; value: string | number; note: string; icon: LucideIcon; tone?: string }) {
  return <article className="panel metric"><div className={`metric-icon tone-${tone}`}><Icon size={19} strokeWidth={1.9} /></div><span>{label}</span><strong>{value}</strong><small>{note}</small></article>
}

export function ShiftBadge({ row }: { row: Attendance }) {
  const shift = shiftOf(row)
  const Icon = shift === 'day' ? Sun : shift === 'night' ? Moon : CircleAlert
  return <span className={`shift-badge shift-${shift}`}><Icon size={14} />{shiftName(row)}</span>
}

export function AttendanceList({ rows, onSelect }: { rows: Attendance[]; onSelect: (date: string) => void }) {
  return <div className="attendance-list">{rows.map((row) => <button key={row.date} className="attendance-line" onClick={() => onSelect(row.date)}>
    <span className={`day-chip ${missing(row) ? 'tone-orange' : `tone-${shiftOf(row) === 'night' ? 'purple' : 'blue'}`}`}>{shortDate(row.date)}</span>
    <span className="row-name"><strong>{row.weekday ?? 'Bản ghi chấm công'}</strong><small>{shiftName(row)}</small></span>
    <span className="row-times">{time(row.checkIn)} <span>–</span> {time(row.checkOut)}</span>
    <ChevronRight className="row-chevron" size={16} />
  </button>)}</div>
}

export const syncLabels: Record<Sync['status'], string> = { disabled: 'Đồng bộ trực tiếp đang tắt', ready: 'Chờ đồng bộ lần đầu', success: 'Cổng Cresyn đã phản hồi', unavailable: 'Mất kết nối Cresyn' }

export function SyncPanel({ sync, busy, onSync }: { sync: Sync; busy: boolean; onSync: () => void }) {
  const Icon = sync.status === 'unavailable' ? CloudOff : Database
  const hasData = sync.lastSuccess || sync.lastImport
  return <section className="panel sync-panel"><div className="sync-main"><span className={`metric-icon ${sync.status === 'unavailable' ? 'tone-orange' : 'tone-green'}`}><Icon size={20} /></span>
    <div><h2>{syncLabels[sync.status]}</h2><p>{sync.status === 'unavailable' ? hasData ? 'Đang hiển thị dữ liệu đã lưu, có thể đã cũ.' : 'Chưa có dữ liệu đã lưu để hiển thị.' : sync.lastImport && (!sync.lastSuccess || sync.lastImport > sync.lastSuccess) ? 'Nguồn gần nhất · Tệp JSON đã nhập' : hasData ? 'Nguồn gần nhất · Dữ liệu Cresyn đã lưu' : 'Chưa có dữ liệu đã lưu'}</p></div></div>
    <div className="sync-meta"><span>Đồng bộ thành công</span><strong>{stamp(sync.lastSuccess)}</strong></div>
    <div className="sync-meta"><span>Nhập JSON gần nhất</span><strong>{stamp(sync.lastImport)}</strong></div>
    <button className="btn btn-secondary" onClick={onSync} disabled={!sync.enabled || busy || sync.active} title={!sync.enabled ? 'Cần cổng tích hợp được cấp quyền' : undefined}><RefreshCw size={16} className={busy ? 'spinning' : ''} />{busy || sync.active ? 'Đang đồng bộ' : 'Đồng bộ ngay'}</button>
  </section>
}

export function SyncHistory({ logs }: { logs: SyncLog[] }) {
  if (!logs.length) return <div className="muted empty-inline">Chưa có lần nhập hoặc đồng bộ nào.</div>
  return <div className="history">{logs.map((log, index) => <div key={`${log.time}-${index}`}>
    <span className={`history-dot ${log.status === 'unavailable' ? 'history-warning' : ''}`} />
    <div><strong>{log.source === 'import' ? 'Nhập tệp JSON' : 'Đồng bộ Cresyn'}</strong><small>{stamp(log.time)}</small></div>
    <span>{log.status === 'success' ? `${number(log.count)} bản ghi` : 'Mất kết nối'}</span>
  </div>)}</div>
}
