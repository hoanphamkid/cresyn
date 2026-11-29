import { describe, expect, it, vi } from 'vitest'
import { defaultSalary, duration, estimateSalary, summarize, type Attendance } from '../shared/attendance'
import { classifyPaidShift, estimateSalaryFromAttendance } from '../shared/paidShifts'
import { estimateMonthPay, groupPayrollDays } from '../shared/payrollGroups'
import type { Settings } from '../shared/schemas'
import { parseDevExpress } from '../server/parsers/devexpress'
import { CresynAttendanceProvider, RetryableSyncError, validateRows, type AttendanceQuery } from '../server/providers/attendance'
import { retryAttendance } from '../server/services/sync'
import { Types } from 'mongoose'

const row: Attendance = { employeeId: 'TEST-01', fullName: 'Nguyễn Văn A', date: '2026-11-29', weekday: 'Chủ nhật',
  shiftCode: '20H_THAYDOI', checkIn: '20:00:00', checkOut: '08:00:00' }
const query: AttendanceQuery = { employeeId: row.employeeId, userId: new Types.ObjectId() }
const html = `<table id="PlaceHolderBody_ucBCLT_View1_gridView_DXMainTable"><tbody>
  <tr><th>Tiêu đề</th></tr><tr id="grid_DXDataRow0"><td>TEST-01</td><td>Nguy&#7877;n Văn A</td><td>29/11/2026</td>
  <td>Chủ nhật</td><td>20H_THAYDOI</td><td>20:00</td><td>&nbsp;</td></tr></tbody></table>`

describe('DevExpress', () => {
  it('decodes callbacks and HTML cells, preserves Vietnamese text and normalizes blank clocks', () => {
    const wrapper = `0|/*DX*/({'result':{'stateObject':{'x':1},'html':${JSON.stringify(html)}}})`
    expect(parseDevExpress(wrapper)).toEqual([{ ...row, checkOut: null }])
    expect(parseDevExpress(html)).toEqual([{ ...row, checkOut: null }])
  })

  it('rejects invalid or executable payloads and unexpected HTML', () => {
    expect(() => parseDevExpress('0|/*DX*/(alert(1))')).toThrow()
    expect(() => parseDevExpress('<form>Đăng nhập</form>')).toThrow()
    expect(() => parseDevExpress(html.replace('29/11/2026', '31/11/2026'))).toThrow()
  })
})

describe('Attendance calculations', () => {
  it('handles night shifts across midnight and uncertain day times', () => {
    expect(duration(row)).toBe(12 * 3600)
    expect(duration({ ...row, shiftCode: '8H_THAYDOI' })).toBeNull()
    expect(duration({ ...row, checkOut: null })).toBeNull()
  })

  it('keeps missing records as missing and estimates salary from user settings', () => {
    const missing = { ...row, date: '2026-11-30', checkOut: null }
    expect(summarize([row, missing])).toEqual({ attended: 2, day: 0, night: 2, missing: 1, seconds: 43200 })
    const config = { ...defaultSalary, night: 200_000, sunday: 30_000, overtimeRate: 20_000,
      overtimeAfter: 8, breakMinutes: 60, allowance: 50_000, bonus: 10_000, deduction: 5000 }
    expect(estimateSalary([row, missing], config)).toMatchObject({ eligible: 1, overtimeSeconds: 10800, total: 345000 })
  })

  it('classifies a single shift using elapsed time, configured breaks and the date the shift starts', () => {
    const friday = { ...row, date: '2026-11-27' }
    expect(classifyPaidShift(friday, 60)).toBe('nightLong')
    expect(classifyPaidShift({ ...friday, checkOut: '05:40:00' }, 60)).toBe('nightStandard')
    expect(classifyPaidShift({ ...friday, checkOut: '05:39:59' }, 60)).toBeNull()
    expect(classifyPaidShift({ ...friday, shiftCode: '8H_THAYDOI', checkIn: '08:00:00', checkOut: '20:00:00' }, 60)).toBe('dayLong')
    expect(classifyPaidShift(row, 60)).toBe('sundayNight')
    expect(classifyPaidShift(row, 61)).toBeNull()
    expect(classifyPaidShift({ ...row, shiftCode: '8H_THAYDOI', checkIn: '08:00:00', checkOut: '19:00:00' }, 0)).toBe('sundayDay')
    expect(classifyPaidShift({ ...row, checkOut: null }, 0)).toBeNull()
    expect(classifyPaidShift({ ...row, shiftCode: null }, 0)).toBeNull()
  })

  it('adds the daily rates for eligible shifts and applies monthly adjustments once', () => {
    const rates = { dayLong: 350_000, dayStandard: 230_000, nightLong: 400_000, nightStandard: 280_000, sundayDay: 500_000, sundayNight: 550_000 }
    const rows = [{ ...row, date: '2026-11-27' }, { ...row, date: '2026-11-26', checkOut: '05:40:00' }, row,
      { ...row, date: '2026-11-28', checkOut: null }, { ...row, date: '2026-11-30', checkIn: null, checkOut: null }]
    const config = { ...defaultSalary, breakMinutes: 60, night: 200_000, sunday: 30_000, overtimeRate: 20_000,
      overtimeAfter: 8, allowance: 50_000, bonus: 10_000, deduction: 5_000 }
    expect(estimateSalaryFromAttendance(rows, config, rates)).toMatchObject({ basis: 'shiftRates', eligible: 3,
      unpriced: 1, shifts: 1_230_000, overtime: 0, sunday: 0, total: 1_285_000 })
    expect(estimateSalaryFromAttendance(rows, config)).toMatchObject({ ...estimateSalary(rows, config), basis: 'standard' })
  })

  it('prices explicit week dates after the start date without inserting or splitting days', () => {
    const settings: Settings = { theme: 'system', salary: { ...defaultSalary, allowance: 20_000 }, payrollStartDate: '2026-10-21',
      paidShifts: { rates: { dayLong: 350_000, dayStandard: 230_000, nightLong: 400_000, nightStandard: 280_000, sundayDay: 500_000, sundayNight: 550_000 } } }
    const rows = ['2026-10-20', '2026-10-21', '2026-10-23', '2026-10-31', '2026-11-01'].map((date) => ({ ...row, date }))
    const october = estimateMonthPay(rows, '2026-10', settings)
    const groups = groupPayrollDays(october, settings, [{ number: 1, dates: ['2026-10-21', '2026-10-22', '2026-10-23'] }, { number: 4, dates: ['2026-10-30', '2026-10-31'] }])
    expect(october.estimate).toMatchObject({ eligible: 3, total: 1_220_000 })
    expect(groups[0]).toEqual({ number: 1, total: 800_000, days: [
      { date: '2026-10-21', amount: 400_000 }, { date: '2026-10-22', amount: null }, { date: '2026-10-23', amount: 400_000 },
    ] })
    expect(groups.at(-1)).toMatchObject({ number: 4, total: 400_000, days: [{ date: '2026-10-30' }, { date: '2026-10-31' }] })
    const november = groupPayrollDays(estimateMonthPay(rows, '2026-11', settings), settings, [{ number: 4, dates: ['2026-11-01'] }, { number: 5, dates: [] }])
    expect(november[0]).toEqual({ number: 4, total: 550_000, days: [{ date: '2026-11-01', amount: 550_000 }] })
    expect(november[1]).toEqual({ number: 5, days: [], total: 0 })
    const september = estimateMonthPay(rows, '2026-09', settings)
    expect(september.estimate.total).toBe(0)
    expect(groupPayrollDays(september, settings, [])).toEqual([])
  })

  it('reconciles displayed daily overtime with a once-rounded monthly amount', () => {
    const settings: Settings = { theme: 'system', salary: { ...defaultSalary, day: 100, overtimeAfter: 8, overtimeRate: 1800 } }
    const rows = ['2026-11-01', '2026-11-02'].map((date) => ({ ...row, date, shiftCode: '8H_THAYDOI', checkIn: '08:00:00', checkOut: '16:00:01' }))
    const month = estimateMonthPay(rows, '2026-11', settings)
    expect(month.estimate.total).toBe(201)
    expect(groupPayrollDays(month, settings, [{ number: 1, dates: rows.map((row) => row.date) }])[0]).toMatchObject({ total: 201, days: [{ amount: 101 }, { amount: 100 }] })
  })

  it('deduplicates identical rows and rejects conflicting dates or another employee', () => {
    expect(validateRows([row, { ...row }], query)).toEqual([row])
    expect(() => validateRows([row, { ...row, checkIn: null }], query)).toThrow(/hai bản ghi/)
    expect(() => validateRows([{ ...row, employeeId: 'TEST-02' }], query)).toThrow(/mã nhân viên khác/)
  })
})

describe('Authorized sync provider', () => {
  it('applies an abort timeout and limits retries', async () => {
    const getAttendance = vi.fn(async ({ signal }: AttendanceQuery) => {
      const keepAlive = setTimeout(() => undefined, 100)
      try {
        await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))
        return []
      } finally { clearTimeout(keepAlive) }
    })
    await expect(retryAttendance({ getAttendance }, query, 10, 1)).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(getAttendance).toHaveBeenCalledTimes(3)
  })

  it('sends scoped parameters to HTTPS and fails on an upstream outage', async () => {
    expect(() => new CresynAttendanceProvider(new URL('http://example.invalid'), 'test-token')).toThrow()
    const provider = new CresynAttendanceProvider(new URL('https://example.invalid/attendance'), 'test-token')
    const fetch = vi.fn().mockResolvedValueOnce(Response.json([row])).mockResolvedValueOnce(new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    try {
      expect(await provider.getAttendance(query)).toEqual([row])
      expect(String(fetch.mock.calls[0][0])).toBe('https://example.invalid/attendance?employeeId=TEST-01')
      expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer test-token' } })
      await expect(provider.getAttendance(query)).rejects.toBeInstanceOf(RetryableSyncError)
    } finally { vi.unstubAllGlobals() }
  })
})
