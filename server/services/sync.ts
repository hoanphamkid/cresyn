import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { type ClientSession } from 'mongoose'
import { addMonths, localDate, type Attendance } from '../../shared/attendance.js'
import { liveConfig } from '../config/runtime.js'
import { AttendanceRows, connect, Employees, ManualAttendanceRows, PayrollPlans, PayrollStatuses, SalarySettings, SyncLogs, UserSettings } from '../models/database.js'
import { CachedAttendanceProvider, CresynAttendanceProvider, RetryableSyncError, type AttendanceProvider, type AttendanceQuery, type Owner } from '../providers/attendance.js'

export const cache = new CachedAttendanceProvider()
const epoch = new Date(0)

export async function retryAttendance(provider: AttendanceProvider, query: AttendanceQuery, timeout = 2500, backoff = 250) {
  for (let attempt = 0; ; attempt++) {
    const signal = AbortSignal.timeout(timeout)
    try {
      return await provider.getAttendance({ ...query, signal })
    } catch (error) {
      const retryable = signal.aborted || error instanceof RetryableSyncError || error instanceof TypeError
      if (!retryable || attempt >= 2) throw error
      await pause(backoff * 2 ** attempt)
    }
  }
}

async function save(owner: Owner, rows: Attendance[], source: 'import' | 'live', session: ClientSession, time: Date) {
  await cache.upsert(owner, rows, session)
  await SyncLogs.create([{ userId: owner.userId, source, status: 'success', time, count: rows.length }], { session })
}

export async function importRows(owner: Owner, rows: Attendance[]) {
  const db = await connect()
  await db.connection.transaction(async (session) => {
    const time = new Date()
    await Employees.updateOne(owner, { $set: { fullName: rows.at(-1)?.fullName, lastImport: time } }, { session })
    await save(owner, rows, 'import', session, time)
  })
}

export async function deletePersonalData(owner: Owner) {
  const db = await connect()
  await db.connection.transaction(async (session) => {
    await Employees.updateOne(owner, { $set: { fullName: null, lease: null, leaseUntil: epoch, retryAfter: epoch,
      lastSuccess: null, lastAttempt: null, lastImport: null, manualAttendanceUpdated: null, syncState: null, autoSync: false } }, { session })
    await AttendanceRows.deleteMany(owner, { session })
    await ManualAttendanceRows.deleteMany(owner, { session })
    await SalarySettings.deleteOne({ userId: owner.userId }, { session })
    await PayrollPlans.deleteMany({ userId: owner.userId }, { session })
    await PayrollStatuses.deleteMany({ userId: owner.userId }, { session })
    await UserSettings.deleteOne({ userId: owner.userId }, { session })
    await SyncLogs.deleteMany({ userId: owner.userId }, { session })
  })
}

export async function syncStatus(owner: Owner) {
  const [employee, logs] = await Promise.all([
    Employees.findOne(owner).lean(),
    SyncLogs.find({ userId: owner.userId }).select('source status count time -_id').sort({ time: -1 }).limit(20).lean(),
  ])
  const { enabled } = liveConfig()
  const status = enabled ? employee?.syncState ?? 'ready' : 'disabled'
  const active = !!employee?.lease && !!employee.leaseUntil && employee.leaseUntil > new Date()
  return { enabled, status, active, autoSync: employee?.autoSync ?? true,
    lastSuccess: employee?.lastSuccess ?? null, lastImport: employee?.lastImport ?? null,
    lastAttempt: employee?.lastAttempt ?? null, retryAfter: employee?.retryAfter ?? null, logs }
}

export async function syncAttendance(owner: Owner, manual = false, provider?: AttendanceProvider) {
  const config = liveConfig()
  if (!config.enabled && !provider) return 'disabled'
  const upstream = provider ?? (config.enabled ? new CresynAttendanceProvider(config.url, config.token) : undefined)
  if (!upstream) return 'disabled'
  const now = new Date()
  const lease = randomUUID()
  const lock = await Employees.findOneAndUpdate({ ...owner, leaseUntil: { $lte: now }, retryAfter: { $lte: now },
    ...(manual ? {} : { autoSync: true }) }, { $set: { lease, lastAttempt: now, autoSync: true,
    leaseUntil: new Date(now.getTime() + 25_000), retryAfter: new Date(now.getTime() + config.interval) } }, { returnDocument: 'after' })
  if (!lock) return 'waiting'
  const today = localDate(now)
  const from = `${addMonths(today.slice(0, 7), -2)}-01`
  const db = await connect()
  let rows: Attendance[]
  try {
    rows = await retryAttendance(upstream, { ...owner, from, to: today })
    if (!rows.length) throw new Error('Chưa nhận được bản ghi hợp lệ.')
  } catch {
    await db.connection.transaction(async (session) => {
      const result = await Employees.updateOne({ ...owner, lease }, { $set: { syncState: 'unavailable', lease: null, leaseUntil: epoch } }, { session })
      if (result.matchedCount) await SyncLogs.create([{ userId: owner.userId, source: 'live', status: 'unavailable', count: 0, time: new Date() }], { session })
    })
    return 'unavailable'
  }
  return db.connection.transaction(async (session) => {
    const time = new Date()
    const result = await Employees.updateOne({ ...owner, lease }, { $set: { fullName: rows.at(-1)?.fullName,
      syncState: 'success', lastSuccess: time, lease: null, leaseUntil: epoch } }, { session })
    if (!result.matchedCount) return 'waiting'
    await save(owner, rows, 'live', session, time)
    return 'success'
  })
}
