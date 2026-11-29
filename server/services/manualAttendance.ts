import { manualAttendanceFields } from '../../shared/attendance.js'
import type { ManualAttendanceInput } from '../../shared/schemas.js'
import { HttpError } from '../middleware/auth.js'
import { AttendanceRows, connect, Employees, ManualAttendanceRows } from '../models/database.js'
import type { Owner } from '../providers/attendance.js'

export async function saveManualAttendance(owner: Owner, date: string, update: ManualAttendanceInput) {
  const db = await connect()
  const key = { ...owner, date }
  await db.connection.transaction(async (session) => {
    // Imports and live sync also update this employee in their write transactions.
    await Employees.updateOne(owner, { $set: { manualAttendanceUpdated: new Date() } }, { session })
    const source = await AttendanceRows.findOne(key).select('shiftCode checkIn checkOut').session(session).lean()
    const stored = await ManualAttendanceRows.findOne(key).select('shiftCode checkIn checkOut').session(session).lean()
    const next = { shiftCode: stored?.shiftCode ?? null, checkIn: stored?.checkIn ?? null, checkOut: stored?.checkOut ?? null }
    for (const field of manualAttendanceFields) {
      const value = update[field]
      if (value === undefined) continue
      if (source?.[field] != null) throw new HttpError(409, 'Cresyn đã có dữ liệu cho mục này. Tải lại chi tiết ngày để xem bản ghi mới nhất.')
      next[field] = value
    }
    const shift = source?.shiftCode ?? next.shiftCode
    const checkIn = source?.checkIn ?? next.checkIn
    const checkOut = source?.checkOut ?? next.checkOut
    if (shift === '8H_THAYDOI' && checkIn && checkOut && checkOut < checkIn) {
      throw new HttpError(400, 'Giờ ra của ca ngày phải từ giờ vào trở đi.')
    }
    if (manualAttendanceFields.some((field) => next[field] !== null)) {
      await ManualAttendanceRows.updateOne(key, { $set: next }, { upsert: true, session })
    } else {
      await ManualAttendanceRows.deleteOne(key, { session })
    }
  })
}
