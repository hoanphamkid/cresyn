import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { addMonths, localDate, type Attendance } from '../shared/attendance'
import { totalPaidShifts } from '../shared/paidShifts'
import { createInvite } from '../server/middleware/auth'
import { AttendanceRows, Employees, PayrollPlans, PayrollStatuses, Users } from '../server/models/database'
import { RetryableSyncError } from '../server/providers/attendance'
import { handleApi } from '../server/services/api'
import { syncAttendance } from '../server/services/sync'

const origin = 'http://localhost:5173'
const run = promisify(execFile)
const password = 'test-password-only'
const employeeId = 'EMP-A'
const today = localDate()
const row: Attendance = { employeeId, fullName: 'Nhân viên kiểm thử', date: today, weekday: null,
  shiftCode: '20H_THAYDOI', checkIn: '20:00:00', checkOut: '08:00:00' }
let mongo: MongoMemoryReplSet | undefined
let alice = ''
let bob = ''

function send(path: string, method = 'GET', options: { cookie?: string; data?: unknown; site?: string } = {}) {
  return handleApi(new Request(`${origin}/api${path}`, { method, headers: { Origin: options.site ?? origin,
    ...(options.cookie && { Cookie: options.cookie }), 'Content-Type': 'application/json' },
  ...(options.data !== undefined && { body: JSON.stringify(options.data) }) }))
}

async function register(email: string, id: string) {
  const invite = await createInvite(id, email)
  const response = await send('/auth/register', 'POST', { data: { email, invite, password } })
  expect(response.status).toBe(201)
  expect(response.headers.get('set-cookie')).toContain('HttpOnly')
  return response.headers.get('set-cookie')!.split(';')[0]
}

beforeAll(async () => {
  vi.stubEnv('AUTH_SECRET', 'test-secret-longer-than-thirty-two-characters')
  vi.stubEnv('APP_ORIGIN', origin)
  vi.stubEnv('CRESYN_LIVE_SYNC_ENABLED', 'false')
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  vi.stubEnv('MONGODB_URI', mongo.getUri('cresyn_test'))
  alice = await register('alice@example.test', employeeId)
  bob = await register('bob@example.test', 'EMP-B')
})

afterAll(async () => {
  await mongoose.disconnect()
  await mongo?.stop()
  vi.unstubAllEnvs()
})

describe('Attendance API with MongoDB', () => {
  it('saves arbitrary dates per week, migrates legacy size, locks earlier weeks and persists empty weeks', async () => {
    const id = 'FLEXIBLE-WEEKS'
    const cookie = await register('weeks@example.test', id)
    const user = await Users.findOne({ employeeId: id }).orFail()
    const dates = Array.from({ length: 11 }, (_, index) => `2026-10-${21 + index}`)
    const records = dates.map((date) => ({ ...row, employeeId: id, date }))
    expect((await send('/attendance/import', 'POST', { cookie, data: records })).status).toBe(200)
    const config = await (await send('/settings', 'GET', { cookie })).json()
    await send('/settings', 'PUT', { cookie, data: { ...config, payrollStartDate: '2026-10-21', salary: { ...config.salary, night: 100 } } })
    await PayrollPlans.create({ userId: user._id, month: '2026-10', groupSize: 7, dates })
    await PayrollStatuses.create({ userId: user._id, month: '2026-10', groupNumber: 2, status: 'received' })
    const read = async () => (await send('/salary?month=2026-10', 'GET', { cookie })).json()
    const save = (groupNumber: number, days: string[]) => send('/salary/plan', 'PUT', { cookie, data: { month: '2026-10', groupNumber, dates: days } })
    expect((await read()).groups.map((group: { days: unknown[] }) => group.days.length)).toEqual([7, 4])
    // Nine selected days stay together in week 1; later weeks never double count them.
    expect((await save(1, dates.slice(0, 9))).status).toBe(200)
    const result = await read()
    expect(result).not.toHaveProperty('groupSize')
    expect(result.groups[0]).toMatchObject({ number: 1, total: 900 })
    expect(result.groups[0].days.map((day: { date: string }) => day.date)).toEqual(dates.slice(0, 9))
    expect(result.groups[1]).toMatchObject({ number: 2, total: 200, status: 'received' })
    const stored = await PayrollPlans.findOne({ userId: user._id }).lean()
    expect(stored).not.toHaveProperty('groupSize')
    expect(stored?.groups?.[0].dates).toHaveLength(9)
    expect((await save(2, [dates[0]])).status).toBe(409)
    expect((await save(1, [dates[0], dates[0]])).status).toBe(400)
    expect((await save(1, ['2026-11-01'])).status).toBe(400)
    expect((await save(1, ['2026-10-20'])).status).toBe(400)
    expect((await send('/salary/plan', 'PUT', { cookie, data: { month: '2026-10', groupSize: 7, dates } })).status).toBe(400)
    // Clearing week 1 keeps week 2's identity, dates, status and amount.
    expect((await save(1, [])).status).toBe(200)
    const cleared = await read()
    expect(cleared.groups[0]).toMatchObject({ number: 1, days: [], total: 0 })
    expect(cleared.groups[1]).toEqual(result.groups[1])
    expect(cleared.estimate.total).toBe(200)
    expect((await save(1, dates.slice(0, 9))).status).toBe(200)
    expect((await save(3, [])).status).toBe(200)
    expect((await read()).groups[2]).toMatchObject({ number: 3, days: [], total: 0 })
    expect((await save(1, [])).status).toBe(200)
    expect((await save(2, [])).status).toBe(200)
    expect((await read()).estimate.total).toBe(0)
    expect(await PayrollPlans.countDocuments({ userId: user._id })).toBe(1)
    expect((await send('/salary/plan', 'PUT', { cookie: bob, data: { month: '2026-10', groupNumber: 1, dates: [dates[0]] } })).status).toBe(400)
    expect((await read()).groups[0].days).toEqual([])
    const exported = await (await send('/personal/export', 'GET', { cookie })).json()
    expect(exported.payrollPlans).toHaveLength(1)
    expect(exported.payrollStatuses[0]).toMatchObject({ groupNumber: 2, status: 'received' })
    expect((await send('/personal/data', 'DELETE', { cookie })).status).toBe(200)
    expect(await PayrollPlans.countDocuments({ userId: user._id })).toBe(0)
    expect(await PayrollStatuses.countDocuments({ userId: user._id })).toBe(0)
  })
  it('shows empty week cards and continues numbering across months without moving their payment status', async () => {
    const id = 'CONTINUOUS-WEEKS'
    const cookie = await register('continuous-weeks@example.test', id)
    const user = await Users.findOne({ employeeId: id }).orFail()
    const config = await (await send('/settings', 'GET', { cookie })).json()
    await send('/settings', 'PUT', { cookie, data: { ...config, payrollStartDate: '2026-10-21', salary: { ...config.salary, night: 100 } } })
    const read = async (month: string) => (await send(`/salary?month=${month}`, 'GET', { cookie })).json()
    const save = (month: string, groupNumber: number, dates: string[]) => send('/salary/plan', 'PUT', { cookie, data: { month, groupNumber, dates } })
    // A persisted empty array must still expose an editable week.
    await PayrollPlans.create({ userId: user._id, month: '2026-10', groups: [] })
    expect((await read('2026-10')).groups).toMatchObject([{ number: 1, weekNumber: 1, days: [], total: 0 }])
    expect((await save('2026-10', 1, [])).status).toBe(200)
    expect((await save('2026-10', 2, [])).status).toBe(200)
    expect((await read('2026-10')).groups.map((group: { weekNumber: number }) => group.weekNumber)).toEqual([1, 2])
    const next = await read('2026-11')
    expect(next.groups).toMatchObject([{ number: 1, weekNumber: 3, days: [], total: 0 }])
    expect(next.nextWeekNumber).toBe(4)
    expect((await save('2026-11', 1, [])).status).toBe(200)
    await send('/salary/status', 'PUT', { cookie, data: { month: '2026-11', groupNumber: 1, status: 'received' } })
    expect((await read('2026-11')).groups[0]).toMatchObject({ weekNumber: 3, status: 'received' })
    expect((await read('2026-12')).groups[0]).toMatchObject({ weekNumber: 4, days: [] })
    // Adding an earlier week adjusts the labels, not the identity or status.
    expect((await save('2026-10', 3, [])).status).toBe(200)
    expect((await read('2026-11')).groups[0]).toMatchObject({ number: 1, weekNumber: 4, status: 'received', days: [] })
    const record = { ...row, employeeId: id, date: '2026-11-02' }
    expect((await send('/attendance/import', 'POST', { cookie, data: [record] })).status).toBe(200)
    expect((await save('2026-11', 1, [record.date])).status).toBe(200)
    expect((await read('2026-11')).groups[0]).toMatchObject({ weekNumber: 4, total: 100, status: 'received' })
    expect((await save('2026-11', 1, [])).status).toBe(200)
    expect((await read('2026-11')).groups[0]).toMatchObject({ weekNumber: 4, total: 0, days: [] })
    expect((await save('2026-12', 1, [])).status).toBe(200)
    expect((await read('2027-01')).groups[0]).toMatchObject({ weekNumber: 6, days: [] })
    expect((await read('2026-09')).groups).toEqual([])
    const other = await (await send('/salary?month=2026-11', 'GET', { cookie: bob })).json()
    expect(other.groups[0]).toMatchObject({ weekNumber: 1, status: 'held' })
    expect((await send('/personal/data', 'DELETE', { cookie })).status).toBe(200)
  })

  it('requires authentication, enforces invite identity and rejects cross-origin writes', async () => {
    expect((await send('/profile')).status).toBe(401)
    expect((await send('/attendance/import', 'POST', { cookie: alice, data: [row], site: 'https://elsewhere.test' })).status).toBe(403)
    expect((await send('/attendance/import', 'POST', { cookie: bob, data: [row] })).status).toBe(422)
    const invite = await createInvite(employeeId, 'other@example.test')
    expect((await send('/auth/register', 'POST', { data: { email: 'another@example.test', password, invite } })).status).toBe(403)
    expect((await send('/auth/register', 'POST', { data: { email: 'other@example.test', password, invite } })).status).toBe(409)
  })

  it('accepts login by employee code or email and preserves the remember preference on password change', async () => {
    const email = 'login@example.test'
    const employeeId = '000123'
    await register(email, employeeId)
    const session = await send('/auth/login', 'POST', { data: { identifier: ` ${employeeId} `, password } })
    expect(session.status).toBe(200)
    const sessionHeader = session.headers.get('set-cookie')!
    expect(sessionHeader).toContain('HttpOnly')
    expect(sessionHeader).not.toContain('Max-Age')
    const cookie = sessionHeader.split(';')[0]
    expect(await (await send('/profile', 'GET', { cookie })).json()).toMatchObject({ employeeId })

    const remembered = await send('/auth/login', 'POST', { data: { identifier: ` ${email.toUpperCase()} `, password, remember: true } })
    expect(remembered.status).toBe(200)
    expect(remembered.headers.get('set-cookie')).toContain('Max-Age=604800')
    const failed = await send('/auth/login', 'POST', { data: { identifier: employeeId, password: 'incorrect-password', remember: true } })
    expect(failed.status).toBe(401)
    expect(failed.headers.has('set-cookie')).toBe(false)

    const newPassword = 'replacement-test-password'
    const changed = await send('/auth/password', 'PUT', { cookie, data: { current: password, password: newPassword } })
    expect(changed.status).toBe(200)
    expect(changed.headers.get('set-cookie')).not.toContain('Max-Age')
    expect((await send('/profile', 'GET', { cookie })).status).toBe(401)
    const legacy = await send('/auth/login', 'POST', { data: { email, password: newPassword } })
    expect(legacy.status).toBe(200)
  })

  it('deduplicates and atomically upserts imported records, scoped to the owner', async () => {
    const operations = await Promise.all([1, 2].map(() => send('/attendance/import', 'POST', { cookie: alice, data: [row, row] })))
    for (const response of operations) expect(await response.json()).toMatchObject({ count: 1 })
    const edited = { ...row, checkOut: '08:10:00' }
    expect((await send('/attendance/import', 'POST', { cookie: alice, data: [edited] })).status).toBe(200)
    expect(await AttendanceRows.countDocuments()).toBe(1)
    const response = await send(`/attendance/${row.date}`, 'GET', { cookie: alice })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ row: edited })
    expect(await (await send(`/dispatch?route=attendance%2F${row.date}`, 'GET', { cookie: alice })).json()).toEqual({ row: edited })
    expect(await (await send(`/attendance/${row.date}`, 'GET', { cookie: bob })).json()).toEqual({ row: null })
    expect(await (await send(`/attendance?month=${today.slice(0, 7)}`, 'GET', { cookie: bob })).json()).toEqual({ rows: [] })
    const earlier = addMonths(today.slice(0, 7), -1)
    expect(await (await send(`/attendance?month=${earlier}`, 'GET', { cookie: alice })).json()).toEqual({ rows: [] })
  })

  it('uses saved rates in monthly pay across views and preserves earlier settings', async () => {
    const original = await (await send('/settings', 'GET', { cookie: alice })).json()
    const paidShifts = {
      expected: 7,
      rates: { dayLong: 350_000, dayStandard: 230_000, nightLong: 400_000, nightStandard: 280_000, sundayDay: 500_000, sundayNight: 550_000 },
      counts: { dayLong: 3, dayStandard: 2, nightLong: 2, nightStandard: 0, sundayDay: 0, sundayNight: 0 },
    }
    expect(totalPaidShifts(paidShifts)).toEqual({ count: 7, total: 2_310_000 })
    const saved = await send('/settings', 'PUT', { cookie: alice, data: { ...original, paidShifts } })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ paidShifts })
    expect((await send('/settings', 'PUT', { cookie: alice, data: { ...original, paidShifts: { ...paidShifts, expected: 6 } } })).status).toBe(400)
    expect(await (await send('/settings', 'PUT', { cookie: alice, data: original })).json()).toMatchObject({ paidShifts })
    expect(await (await send('/settings', 'GET', { cookie: bob })).json()).not.toHaveProperty('paidShifts')
    const total = new Date(`${today}T00:00:00Z`).getUTCDay() === 0 ? 550_000 : 400_000
    const month = today.slice(0, 7)
    expect(await (await send(`/salary?month=${month}`, 'GET', { cookie: alice })).json()).toMatchObject({ estimate: { basis: 'shiftRates', total, eligible: 1 } })
    expect(await (await send(`/dashboard?month=${month}`, 'GET', { cookie: alice })).json()).toMatchObject({ salary: { total, eligible: 1 } })
    const statistics = await (await send(`/statistics?month=${month}`, 'GET', { cookie: alice })).json()
    expect(statistics.months.at(-1)).toMatchObject({ month, salary: total })
    expect((await send('/settings', 'PUT', { cookie: alice, data: { ...original, paidShifts: { rates: paidShifts.rates } } })).status).toBe(200)
    expect((await send('/settings', 'PUT', { cookie: alice, data: { ...original, payrollStartDate: today } })).status).toBe(200)
    expect(await (await send('/settings', 'PUT', { cookie: alice, data: original })).json()).toMatchObject({ payrollStartDate: today })
    const grouped = await (await send(`/salary?month=${month}`, 'GET', { cookie: alice })).json()
    expect(grouped.groups[0]).toMatchObject({ number: 1, total })
    expect(grouped.groups[0].days[0]).toEqual({ date: today, amount: total })
    expect(await (await send(`/salary?month=${addMonths(month, -1)}`, 'GET', { cookie: alice })).json()).toMatchObject({ groups: [], estimate: { total: 0 } })
  })

  it('limits employee lookup and attendance to explicitly granted accounts and enforces revocation', async () => {
    const lookup = '/attendance/employees'
    const month = `/attendance?month=${today.slice(0, 7)}&employeeId=${employeeId}`
    const detail = `/attendance/${today}?employeeId=${employeeId}`
    const own = { employeeId: 'EMP-B', fullName: null }
    const employee = { employeeId, fullName: row.fullName }
    const access = (action: string) => run(process.execPath, ['--import', 'tsx', 'server/attendance-access.ts', action, 'bob@example.test', employeeId])
    await Users.collection.updateOne({ employeeId: own.employeeId }, { $unset: { attendanceAccess: '' } })
    expect((await send(lookup)).status).toBe(401)
    expect(await (await send(lookup, 'GET', { cookie: bob })).json()).toEqual({ employees: [own] })
    for (const url of [month, detail]) expect((await send(url, 'GET', { cookie: bob })).status).toBe(404)
    expect((await send(`${detail}..`, 'GET', { cookie: bob })).status).toBe(400)

    await access('grant')
    expect(await (await send(lookup, 'GET', { cookie: bob })).json()).toEqual({ employees: [employee, own] })
    expect(await (await send(month, 'GET', { cookie: bob })).json()).toMatchObject({ rows: [{ employeeId, date: today }] })
    expect(await (await send(detail, 'GET', { cookie: bob })).json()).toMatchObject({ row: { employeeId, checkOut: '08:10:00' } })
    expect((await send(`/attendance/${today}?employeeId=${own.employeeId}`, 'GET', { cookie: alice })).status).toBe(404)
    expect((await send('/attendance/import', 'POST', { cookie: bob, data: [row] })).status).toBe(422)
    expect(await (await send(`/dashboard?month=${today.slice(0, 7)}&employeeId=${employeeId}`, 'GET', { cookie: bob })).json()).toMatchObject({ rows: [] })
    expect(await (await send(`/personal/export?employeeId=${employeeId}`, 'GET', { cookie: bob })).json()).toMatchObject({ attendance: [] })

    await access('revoke')
    expect(await (await send(lookup, 'GET', { cookie: bob })).json()).toEqual({ employees: [own] })
    for (const url of [month, detail]) expect((await send(url, 'GET', { cookie: bob })).status).toBe(404)
  }, 15_000)

  it('adds and clears manual values on owned dates while preferring source punches', async () => {
    const employeeId = 'EMP-MANUAL'
    const cookie = await register('manual@example.test', employeeId)
    const date = '2026-11-28'
    const manualOnly = '2026-11-29'
    const imported = { ...row, employeeId, date, checkOut: null }
    const update = (date: string, data: unknown) => send(`/attendance/${date}/manual`, 'PUT', { cookie, data })
    const detail = async (date: string) => (await send(`/attendance/${date}`, 'GET', { cookie })).json()
    expect((await send('/attendance/import', 'POST', { cookie, data: [imported] })).status).toBe(200)
    expect((await send(`/attendance/${date}/manual?employeeId=${employeeId}`, 'PUT', { cookie: bob, data: { checkOut: '08:00' } })).status).toBe(403)
    expect((await update(date, { checkIn: '19:55' })).status).toBe(409)
    expect((await update(date, { checkOut: '25:00' })).status).toBe(400)
    expect((await update(date, { checkOut: '08:04' })).status).toBe(200)
    expect(await detail(date)).toEqual({ row: { ...imported, checkOut: '08:04:00', manualFields: ['checkOut'] } })
    expect(await (await send('/personal/export', 'GET', { cookie })).json()).toMatchObject({ attendance: [imported], manualAttendance: [{ date, checkOut: '08:04:00' }] })

    const updated = { ...imported, checkOut: '07:58:00' }
    expect((await send('/attendance/import', 'POST', { cookie, data: [updated] })).status).toBe(200)
    expect(await detail(date)).toEqual({ row: updated })

    expect((await update(manualOnly, { shiftCode: '8H_THAYDOI', checkIn: '08:10' })).status).toBe(200)
    expect((await update(manualOnly, { checkOut: '07:59' })).status).toBe(400)
    expect((await update(manualOnly, { checkOut: '20:13:42' })).status).toBe(200)
    expect(await (await send('/attendance?month=2026-11', 'GET', { cookie })).json()).toMatchObject({ rows: [updated,
      { date: manualOnly, checkIn: '08:10:00', checkOut: '20:13:42', manualFields: ['shiftCode', 'checkIn', 'checkOut'] }] })
    expect(await (await send('/profile', 'GET', { cookie })).json()).toMatchObject({ latestDate: manualOnly })
    expect((await update(manualOnly, { shiftCode: null, checkIn: null, checkOut: null })).status).toBe(200)
    expect(await detail(manualOnly)).toEqual({ row: null })
    expect((await send('/personal/data', 'DELETE', { cookie })).status).toBe(200)
    expect(await (await send('/personal/export', 'GET', { cookie })).json()).toMatchObject({ attendance: [], manualAttendance: [] })
  })

  it('stays in cache mode by default and preserves cached data and last success during an outage', async () => {
    expect(await (await send('/sync', 'POST', { cookie: alice, data: { mode: 'manual' } })).json()).toMatchObject({ outcome: 'disabled' })
    const user = await Users.findOne({ employeeId }).orFail()
    const owner = { userId: user._id, employeeId }
    const liveRow = { ...row, checkOut: '08:15:00' }
    expect(await syncAttendance(owner, true, { getAttendance: async () => [liveRow] })).toBe('success')
    const success = await Employees.findOne(owner).orFail()
    await Employees.updateOne(owner, { $set: { retryAfter: new Date(0) } })
    vi.stubEnv('CRESYN_LIVE_SYNC_ENABLED', 'true')
    vi.stubEnv('CRESYN_APPROVED_URL', 'https://example.invalid/attendance')
    vi.stubEnv('CRESYN_APPROVED_TOKEN', 'test-token')
    const getAttendance = vi.fn(async () => { throw new RetryableSyncError('Outage') })
    expect(await syncAttendance(owner, true, { getAttendance })).toBe('unavailable')
    expect(getAttendance).toHaveBeenCalledTimes(3)
    const response = await send(`/dashboard?month=${today.slice(0, 7)}`, 'GET', { cookie: alice })
    expect(await response.json()).toMatchObject({ rows: [liveRow], sync: { status: 'unavailable', lastSuccess: success.lastSuccess!.toISOString() } })
  })

  it('exports only owned data, deletes it without reactivating auto-sync, and revokes the session on logout', async () => {
    expect(await (await send('/personal/export', 'GET', { cookie: bob })).json()).toMatchObject({ attendance: [], history: [] })
    expect(await (await send('/personal/export', 'GET', { cookie: alice })).json()).toMatchObject({ attendance: [{ employeeId }] })
    expect((await send('/personal/data', 'DELETE', { cookie: alice })).status).toBe(200)
    expect(await (await send('/personal/export', 'GET', { cookie: alice })).json()).toMatchObject({ attendance: [], history: [] })
    expect(await (await send('/sync/status', 'GET', { cookie: alice })).json()).toMatchObject({ autoSync: false })
    expect((await send('/auth/logout', 'POST', { cookie: alice })).status).toBe(200)
    expect((await send('/profile', 'GET', { cookie: alice })).status).toBe(401)
  })
})
