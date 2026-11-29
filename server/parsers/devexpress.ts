import { load } from 'cheerio'
import JSON5 from 'json5'
import { attendanceSchema, type Attendance } from '../../shared/schemas.js'

const table = 'PlaceHolderBody_ucBCLT_View1_gridView_DXMainTable'

function extractHtml(response: string) {
  const envelope = /^\s*\d+\|\s*\/\*DX\*\/\s*\(([\s\S]*)\)\s*;?\s*$/.exec(response)
  if (!envelope) {
    if (/^\s*</.test(response)) return response
    throw new Error('Phản hồi DevExpress không hợp lệ.')
  }
  const data = JSON5.parse(envelope[1]) as { result?: { html?: unknown } }
  if (typeof data?.result?.html !== 'string') throw new Error('Phản hồi DevExpress thiếu HTML.')
  return data.result.html
}

function normalizeDate(cell: string) {
  const vietnamese = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(cell)
  if (!vietnamese) return cell
  const [, day, month, year] = vietnamese
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

function normalizeTime(cell: string) {
  if (!cell) return null
  const parts = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(cell)
  if (!parts) return cell
  return `${parts[1].padStart(2, '0')}:${parts[2]}:${parts[3] ?? '00'}`
}

export function parseDevExpress(response: string): Attendance[] {
  const $ = load(extractHtml(response))
  const grid = $(`table[id="${table}"]`)
  if (grid.length !== 1) throw new Error('Không tìm thấy bảng chấm công Cresyn.')
  return grid.children('tbody').addBack().children('tr[id*="_DXDataRow"]').toArray().map((row) => {
    const cells = $(row).children('td').map((_, cell) => $(cell).text().trim()).get()
    if (cells.length !== 7) throw new Error('Số cột chấm công không hợp lệ.')
    const [employeeId, fullName, date, weekday, shiftCode, checkIn, checkOut] = cells
    return attendanceSchema.parse({ employeeId, fullName, date: normalizeDate(date), weekday,
      shiftCode, checkIn: normalizeTime(checkIn), checkOut: normalizeTime(checkOut) })
  })
}
