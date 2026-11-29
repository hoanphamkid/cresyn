import { CalendarCheck, Clock3, Moon, Sun, TriangleAlert } from 'lucide-react'
import { MonthlyChart } from '../components/Charts'
import { ErrorBlock, Metrics, MonthControl, PageTitle, Skeleton, SyncHistory } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import type { Statistics as StatisticsData } from '../types'
import { hours, monthLabel, number } from '../utils/format'

export default function Statistics() {
  const { month, setMonth, version, refresh } = useWork()
  const { data, error } = useResource<StatisticsData>(`/statistics?month=${month}`, version)
  const current = data?.months.at(-1)
  const previous = data?.months.at(-2)
  const difference = current && previous ? current.attended - previous.attended : 0
  return <><PageTitle title="Thống kê" description="So sánh chấm công và thu nhập qua sáu tháng."><MonthControl month={month} onChange={setMonth} /></PageTitle>
    {error ? <ErrorBlock error={error} retry={refresh} /> : !data || !current ? <Skeleton /> : <>
      <div className="metric-grid"><Metrics label="Ngày có chấm công" value={number(current.attended)} note={difference ? `${difference > 0 ? '+' : ''}${difference} ngày so với ${monthLabel(previous!.month).toLowerCase()}` : 'Bằng tháng trước'} icon={CalendarCheck} />
        <Metrics label="Ca ngày" value={number(current.day)} note="Ca ngày có ghi nhận" icon={Sun} tone="blue" />
        <Metrics label="Ca đêm" value={number(current.night)} note="Ca đêm có ghi nhận" icon={Moon} tone="purple" />
        <Metrics label="Thời lượng chấm công" value={hours(current.seconds)} note="Khoảng cách giữa hai mốc giờ" icon={Clock3} tone="blue" />
        <Metrics label="Thiếu dữ liệu" value={current.missing} note="Thiếu giờ vào hoặc giờ ra" icon={TriangleAlert} tone="orange" /></div>
      <div className="balanced-grid"><section className="panel padded"><div className="section-head"><div><h2>Chấm công theo tháng</h2><p>Số ngày có chấm công và số ngày thiếu mốc</p></div></div><MonthlyChart months={data.months} /></section>
        <section className="panel padded"><div className="section-head"><div><h2>Lương dự kiến theo tháng</h2><p>Theo cấu hình hiện tại · đơn vị đồng</p></div></div><MonthlyChart months={data.months} salary /></section></div>
      <section className="panel padded"><div className="section-head"><div><h2>Lịch sử đồng bộ</h2><p>20 lần nhập và đồng bộ gần nhất</p></div></div><SyncHistory logs={data.sync.logs} /></section>
    </>}
  </>
}
