import { shiftOf, TIMEZONE, type Attendance } from '../../shared/attendance'

const numbers = new Intl.NumberFormat('vi-VN')
export const number = (value: number) => numbers.format(value)
export const money = (value: number) => `${number(value)} ₫`
export const time = (value: string | null) => value?.slice(0, 5) ?? '—'
export const shortDate = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}`
export const longDate = (value: string) => `${shortDate(value)}/${value.slice(0, 4)}`
export const monthLabel = (value: string) => `Tháng ${Number(value.slice(5))}, ${value.slice(0, 4)}`
export const shiftName = (row: Attendance) => ({ day: 'Ca ngày', night: 'Ca đêm', other: 'Ca chưa xác định' })[shiftOf(row)]
export const stamp = (value: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { timeZone: TIMEZONE,
  dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : 'Chưa có'
export function hours(seconds: number | null, exact = false) {
  if (seconds === null) return '—'
  const minutes = Math.floor(seconds / 60)
  const result = `${Math.floor(minutes / 60)} giờ ${String(minutes % 60).padStart(2, '0')} phút`
  return exact && seconds % 60 ? `${result} ${seconds % 60} giây` : result
}
