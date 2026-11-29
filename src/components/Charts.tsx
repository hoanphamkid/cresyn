import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { missing, shiftOf, type Attendance } from '../../shared/attendance'
import type { Monthly, Summary } from '../types'
import { money, number } from '../utils/format'

function ChartTooltip({ active, label, payload, moneyMode = false }: { active?: boolean; label?: string | number; payload?: readonly { name?: string | number; value?: unknown; color?: string }[]; moneyMode?: boolean }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><strong>{label}</strong>{payload.map((item) => <div key={item.name}>
    <i style={{ background: item.color }} />{item.name}<b>{typeof item.value === 'number' ? moneyMode ? money(item.value) : number(item.value) : '—'}</b></div>)}</div>
}

export function AttendanceChart({ rows }: { rows: Attendance[] }) {
  const data = Array.from({ length: 5 }, (_, index) => ({ name: `Tuần ${index + 1}`, day: 0, night: 0, missing: 0 }))
  rows.forEach((row) => {
    const week = data[Math.floor((Number(row.date.slice(8)) - 1) / 7)]
    const shift = shiftOf(row)
    if (missing(row)) week.missing++
    else if (shift !== 'other') week[shift]++
  })
  return <div className="chart" aria-label="Số bản ghi theo nhóm 7 ngày trong tháng">
    <ResponsiveContainer width="100%" height="100%"><BarChart data={data} barCategoryGap="28%" margin={{ top: 8, right: 5, bottom: 0, left: -24 }}>
      <CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="4 4" />
      <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} tickMargin={10} />
      <YAxis allowDecimals={false} domain={[0, 7]} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} />
      <Tooltip cursor={{ fill: 'var(--inset)' }} content={<ChartTooltip />} />
      <Bar dataKey="day" name="Ca ngày" fill="var(--chart-day)" radius={[4, 4, 0, 0]} maxBarSize={22} />
      <Bar dataKey="night" name="Ca đêm" fill="var(--chart-night)" radius={[4, 4, 0, 0]} maxBarSize={22} />
      <Bar dataKey="missing" name="Thiếu dữ liệu" fill="var(--chart-missing)" radius={[4, 4, 0, 0]} maxBarSize={22} />
    </BarChart></ResponsiveContainer>
  </div>
}

export function ChartLegend({ keys = ['Ca ngày', 'Ca đêm', 'Thiếu dữ liệu'] }: { keys?: string[] }) {
  return <div className="chart-legend">{keys.map((key, index) => <span key={key}><i style={{ background: ['var(--chart-day)', 'var(--chart-night)', 'var(--chart-missing)'][index] }} />{key}</span>)}</div>
}

export function ShiftRing({ summary }: { summary: Summary }) {
  const total = summary.day + summary.night
  const data = total ? [{ name: 'Ca ngày', value: summary.day }, { name: 'Ca đêm', value: summary.night }] : [{ name: 'Chưa có ca', value: 1 }]
  return <div className="shift-ring-wrap"><div className="shift-ring" aria-label={`${total} lượt ca có chấm công`}>
    <ResponsiveContainer><PieChart><Pie data={data} dataKey="value" innerRadius="71%" outerRadius="96%" startAngle={90} endAngle={-270} paddingAngle={summary.day && summary.night ? 4 : 0} stroke="none">
      {data.map((item, index) => <Cell key={item.name} fill={total ? ['var(--chart-day)', 'var(--chart-night)'][index] : 'var(--line)'} />)}
    </Pie></PieChart></ResponsiveContainer>
    <div><strong>{number(total)}</strong><span>lượt ca</span></div></div>
    <div className="ring-legend"><div><i />Ca ngày <b>{number(summary.day)}</b></div><div><i />Ca đêm <b>{number(summary.night)}</b></div></div>
  </div>
}

export function MonthlyChart({ months, salary = false }: { months: Monthly[]; salary?: boolean }) {
  const data = months.map((item) => ({ ...item, label: `${Number(item.month.slice(5))}/${item.month.slice(2, 4)}` }))
  return <div className="chart" aria-label={salary ? 'Lương dự kiến theo tháng' : 'Số ngày chấm công theo tháng'}>
    <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 8, right: 5, bottom: 0, left: salary ? 0 : -18 }}>
      <CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="4 4" /><XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} tickMargin={10} />
      <YAxis allowDecimals={salary} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} tickFormatter={(value: number) => salary && Math.abs(value) >= 1000 ? `${number(value / 1_000_000)} tr` : number(value)} />
      <Tooltip cursor={{ fill: 'var(--inset)' }} content={<ChartTooltip moneyMode={salary} />} />
      {salary ? <Bar dataKey="salary" name="Lương dự kiến" fill="var(--chart-day)" radius={[5, 5, 0, 0]} maxBarSize={36} /> : <><Bar dataKey="attended" name="Có chấm công" fill="var(--chart-day)" radius={[4, 4, 0, 0]} maxBarSize={28} /><Bar dataKey="missing" name="Thiếu dữ liệu" fill="var(--chart-missing)" radius={[4, 4, 0, 0]} maxBarSize={28} /></>}
    </BarChart></ResponsiveContainer>
  </div>
}
