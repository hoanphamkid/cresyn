import { type ClientSession, type Types } from 'mongoose'
import { manualAttendanceFields, TIMEZONE, type AttendanceView, type ManualAttendanceEntry } from '../../shared/attendance.js'
import { importSchema, type Attendance } from '../../shared/schemas.js'
import { AttendanceRows, Employees, ManualAttendanceRows } from '../models/database.js'
import { parseDevExpress } from '../parsers/devexpress.js'

export class AttendanceInputError extends Error {}

export type Owner = { userId: Types.ObjectId; employeeId: string }
export type AttendanceQuery = Owner & { from?: string; to?: string; signal?: AbortSignal }
export interface AttendanceProvider {
  getAttendance(query: AttendanceQuery): Promise<Attendance[]>
}

export function validateRows(input: unknown, query: AttendanceQuery) {
  const parsed = importSchema.safeParse(input)
  if (!parsed.success) {
    const row = parsed.error.issues[0]?.path[0]
    throw new AttendanceInputError(typeof row === 'number' ? `Bản ghi số ${row + 1} không hợp lệ.` : 'Tệp phải chứa từ 1 đến 4.000 bản ghi hợp lệ.')
  }
  const unique = new Map<string, Attendance>()
  for (const row of parsed.data) {
    if (row.employeeId !== query.employeeId) throw new AttendanceInputError('Tệp chứa mã nhân viên khác với tài khoản này.')
    if ((query.from && row.date < query.from) || (query.to && row.date > query.to)) {
      throw new AttendanceInputError('Ngày chấm công nằm ngoài khoảng yêu cầu.')
    }
    const prior = unique.get(row.date)
    if (prior && JSON.stringify(prior) !== JSON.stringify(row)) throw new AttendanceInputError(`Có hai bản ghi khác nhau cho ngày ${row.date}.`)
    unique.set(row.date, row)
  }
  return [...unique.values()].sort((left, right) => left.date.localeCompare(right.date))
}

export class ImportAttendanceProvider implements AttendanceProvider {
  constructor(private readonly input: unknown) {}

  async getAttendance(query: AttendanceQuery) {
    return validateRows(this.input, query)
  }
}

const attendanceFields = 'employeeId fullName date weekday shiftCode checkIn checkOut -_id'

function attendanceFilter({ userId, employeeId, from, to }: AttendanceQuery) {
  const date = { ...(from && { $gte: from }), ...(to && { $lte: to }) }
  return { userId, employeeId, ...(from || to ? { date } : {}) }
}

export class CachedAttendanceProvider implements AttendanceProvider {
  async getAttendance(query: AttendanceQuery) {
    const rows = await AttendanceRows.find(attendanceFilter(query))
      .select(attendanceFields).sort({ date: 1 }).lean()
    return rows.map((row): Attendance => ({ employeeId: row.employeeId, fullName: row.fullName,
      date: row.date, weekday: row.weekday ?? null, shiftCode: row.shiftCode ?? null,
      checkIn: row.checkIn ?? null, checkOut: row.checkOut ?? null }))
  }

  async getManualAttendance(query: AttendanceQuery): Promise<ManualAttendanceEntry[]> {
    const rows = await ManualAttendanceRows.find(attendanceFilter(query)).select('date shiftCode checkIn checkOut -_id').sort({ date: 1 }).lean()
    return rows.map(({ date, shiftCode, checkIn, checkOut }) => ({ date, shiftCode: shiftCode ?? null, checkIn: checkIn ?? null, checkOut: checkOut ?? null }))
  }

  async getAttendanceView(query: AttendanceQuery): Promise<AttendanceView[]> {
    const [source, manual] = await Promise.all([this.getAttendance(query), this.getManualAttendance(query)])
    if (!manual.length) return source

    const rows = new Map<string, AttendanceView>(source.map((row) => [row.date, row]))
    const employee = manual.some(({ date }) => !rows.has(date))
      ? await Employees.findOne({ userId: query.userId, employeeId: query.employeeId }).select('fullName').lean() : null
    const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: TIMEZONE })
    for (const entry of manual) {
      const row = rows.get(entry.date) ?? { employeeId: query.employeeId, fullName: employee?.fullName ?? '',
        date: entry.date, weekday: weekday.format(new Date(`${entry.date}T00:00:00Z`)), shiftCode: null, checkIn: null, checkOut: null }
      const fields = manualAttendanceFields.filter((field) => row[field] === null && entry[field] !== null)
      if (!fields.length) continue
      for (const field of fields) row[field] = entry[field]
      rows.set(entry.date, { ...row, manualFields: fields })
    }
    return [...rows.values()].sort((left, right) => left.date.localeCompare(right.date))
  }

  async upsert(owner: Owner, rows: Attendance[], session: ClientSession) {
    await AttendanceRows.bulkWrite(rows.map((row) => ({ updateOne: {
      filter: { ...owner, date: row.date }, update: { $set: row }, upsert: true,
    } })), { session })
  }
}

export class RetryableSyncError extends Error {}

export class CresynAttendanceProvider implements AttendanceProvider {
  constructor(private readonly url: URL, private readonly token: string) {
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Cần cổng tích hợp HTTPS đã được cấp quyền.')
  }

  async getAttendance(query: AttendanceQuery) {
    const url = new URL(this.url)
    url.searchParams.set('employeeId', query.employeeId)
    if (query.from) url.searchParams.set('from', query.from)
    if (query.to) url.searchParams.set('to', query.to)
    const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: query.signal,
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json, text/html, text/plain' } })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status >= 500 && response.status <= 599) throw new RetryableSyncError('Cổng tích hợp tạm thời không phản hồi.')
      throw new AttendanceInputError('Cổng tích hợp từ chối yêu cầu.')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new AttendanceInputError('Phản hồi không có dữ liệu.')
    const decoder = new TextDecoder()
    let bytes = 0
    let result = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 2_000_000) {
        await reader.cancel()
        throw new AttendanceInputError('Phản hồi vượt quá kích thước cho phép.')
      }
      result += decoder.decode(value, { stream: true })
    }
    result += decoder.decode()
    let input: unknown
    try {
      input = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(result) : parseDevExpress(result)
    } catch {
      throw new AttendanceInputError('Phản hồi chấm công không hợp lệ.')
    }
    return validateRows(input, query)
  }
}
