import { CalendarCheck, CalendarClock, Clock3, Moon, Sun, TriangleAlert, Wallet } from 'lucide-react'
import { Link } from 'react-router'
import { AttendanceChart, ChartLegend, ShiftRing } from '../components/Charts'
import { AttendanceList, Empty, ErrorBlock, Metrics, MonthControl, PageTitle, ShiftBadge, Skeleton, SyncPanel } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import type { Dashboard as DashboardData } from '../types'
import { longDate, money, number, time } from '../utils/format'

export default function Dashboard() {
  const { month, setMonth, version, refresh, profile, settings, sync, syncing, selectDay } = useWork()
  const { data, error } = useResource<DashboardData>(`/dashboard?month=${month}`, version)
  const hasEstimate = data?.salary.basis === 'shiftRates' || Object.values(settings.salary).some((value) => value > 0)
  return <>
    <PageTitle title="Tổng quan" description="Theo dõi ca làm, chấm công và thu nhập của bạn."><MonthControl month={month} onChange={setMonth} /></PageTitle>
    {error ? <ErrorBlock error={error} retry={refresh} /> : !data ? <Skeleton /> : <>
      <div className="hero-grid">
        <section className="welcome panel"><div className="hero-decoration" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-content"><span className="hero-kicker"><CalendarClock size={17} /> Không gian làm việc cá nhân</span>
            <h2>{profile.fullName ? <>Chào, {profile.fullName}</> : 'Chào mừng bạn'}</h2>
            <p>Mã nhân viên <b>{profile.employeeId}</b></p>
            <div className="hero-shift">{data.current ? <><ShiftBadge row={data.current} /><span>Vào lúc {time(data.current.checkIn)}</span></> : <><Clock3 size={15} /> Chưa xác định ca hiện tại</>}</div>
          </div>
        </section>
        <section className="panel pay-preview"><span className="metric-icon tone-green"><Wallet size={20} /></span><span>Lương dự kiến tháng</span><strong>{hasEstimate ? money(data.salary.total) : '—'}</strong>
          <Link className="text-btn" to="/tien-luong">{hasEstimate ? 'Xem chi tiết tiền lương' : 'Thiết lập cách tính lương'}</Link></section>
      </div>
      <div className="metric-grid">
        <Metrics icon={CalendarCheck} label="Ngày có chấm công" value={number(data.summary.attended)} note="Có ít nhất một mốc giờ" />
        <Metrics icon={Sun} label="Ca ngày" value={number(data.summary.day)} note="Ca 8H có chấm công" tone="blue" />
        <Metrics icon={Moon} label="Ca đêm" value={number(data.summary.night)} note="Ca 20H có chấm công" tone="purple" />
        <Metrics icon={TriangleAlert} label="Thiếu dữ liệu" value={number(data.summary.missing)} note="Thiếu giờ vào hoặc giờ ra" tone="orange" />
      </div>
      <div className="dashboard-charts">
        <section className="panel padded"><div className="section-head"><div><h2>Nhịp làm việc</h2><p>Bản ghi theo nhóm 7 ngày trong tháng</p></div></div>
          {data.rows.length ? <><ChartLegend /><AttendanceChart rows={data.rows} /></> : <Empty />}</section>
        <section className="panel padded"><div className="section-head"><div><h2>Phân bổ ca</h2><p>Ca có chấm công trong tháng</p></div></div><ShiftRing summary={data.summary} /></section>
      </div>
      <SyncPanel sync={data.sync} busy={syncing} onSync={sync} />
      <div className="dashboard-charts recent-grid">
        <section className="panel padded"><div className="section-head"><div><h2>Chấm công gần đây</h2><p>Các bản ghi mới nhất trong tháng đã chọn</p></div><Link className="text-btn" to="/bang-cong">Xem bảng công</Link></div>
          {data.rows.length ? <AttendanceList rows={[...data.rows].reverse().slice(0, 4)} onSelect={selectDay} /> : <Empty />}</section>
        <section className="panel padded"><div className="section-head"><div><h2>Giờ ghi nhận gần nhất</h2><p>Trong tháng đã chọn</p></div></div><div className="clock-pair"><div><span>Giờ vào</span><strong>{time(data.latest.checkIn?.time ?? null)}</strong>{data.latest.checkIn && <span>Bản ghi {longDate(data.latest.checkIn.date)}</span>}</div><div><span>Giờ ra</span><strong>{time(data.latest.checkOut?.time ?? null)}</strong>{data.latest.checkOut && <span>Bản ghi {longDate(data.latest.checkOut.date)}</span>}</div></div></section>
      </div>
    </>}
  </>
}
