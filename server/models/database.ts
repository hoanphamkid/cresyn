import mongoose, { Schema, model } from 'mongoose'

const string = { type: String, required: true } as const
const account = { type: Schema.Types.ObjectId, required: true } as const

export const Users = model('User', new Schema({
  email: { ...string, unique: true }, employeeId: { ...string, unique: true },
  passwordHash: string, sessionVersion: { type: Number, default: 0, required: true },
  attendanceAccess: { type: [Schema.Types.ObjectId], default: [] },
}, { collection: 'users', timestamps: true }))

export const Employees = model('Employee', new Schema({
  userId: { ...account, unique: true }, employeeId: string, fullName: { type: String, default: null },
  lease: { type: String, default: null }, leaseUntil: { type: Date, default: () => new Date(0) },
  retryAfter: { type: Date, default: () => new Date(0) },
  lastSuccess: { type: Date, default: null }, lastAttempt: { type: Date, default: null },
  syncState: { type: String, enum: ['success', 'unavailable'], default: null },
  lastImport: { type: Date, default: null },
  autoSync: { type: Boolean, default: true, required: true },
  settingsUpdated: { type: Date, default: null },
  manualAttendanceUpdated: { type: Date, default: null },
}, { collection: 'employees' }))

const attendance = new Schema({
  userId: account, employeeId: string, fullName: string, date: string,
  weekday: String, shiftCode: String, checkIn: String, checkOut: String,
}, { collection: 'attendance', timestamps: true })
attendance.index({ userId: 1, employeeId: 1, date: 1 }, { unique: true })
export const AttendanceRows = model('AttendanceRow', attendance)

const manualAttendance = new Schema({
  userId: account, employeeId: string, date: string, shiftCode: String, checkIn: String, checkOut: String,
}, { collection: 'manualAttendance', timestamps: true })
manualAttendance.index({ userId: 1, employeeId: 1, date: 1 }, { unique: true })
export const ManualAttendanceRows = model('ManualAttendanceRow', manualAttendance)

export const SalarySettings = model('SalarySettings', new Schema({
  userId: { ...account, unique: true }, values: { type: Schema.Types.Mixed, required: true },
  paidShifts: Schema.Types.Mixed, payrollStartDate: String,
}, { collection: 'salarySettings' }))

const payrollStatus = new Schema({
  userId: account, month: string, groupNumber: { type: Number, min: 1, required: true },
  status: { type: String, enum: ['received', 'held'], required: true },
  dates: { type: [String], default: undefined },
}, { collection: 'payrollStatuses', timestamps: true })
payrollStatus.index({ userId: 1, month: 1, groupNumber: 1 }, { unique: true })
export const PayrollStatuses = model('PayrollStatus', payrollStatus)

const payrollPlan = new Schema({
  userId: account, month: string,
  groups: { type: [new Schema({ number: { type: Number, required: true }, dates: { type: [String], default: [] } }, { _id: false })], default: undefined },
  // Read old plans until their next edit; new writes store explicit groups only.
  groupSize: Number,
  dates: { type: [String], default: [] },
}, { collection: 'payrollPlans', timestamps: true })
payrollPlan.index({ userId: 1, month: 1 }, { unique: true })
export const PayrollPlans = model('PayrollPlan', payrollPlan)

export const UserSettings = model('UserSettings', new Schema({
  userId: { ...account, unique: true }, theme: { type: String, enum: ['system', 'light', 'dark'], required: true },
}, { collection: 'userSettings' }))

const log = new Schema({
  userId: account, source: { type: String, enum: ['import', 'live'], required: true },
  status: { type: String, enum: ['success', 'unavailable'], required: true },
  count: { type: Number, required: true }, time: { type: Date, required: true },
}, { collection: 'syncLogs' })
log.index({ userId: 1, time: -1 })
export const SyncLogs = model('SyncLog', log)

const limits = new Schema({ key: { ...string, unique: true }, hits: { type: Number, default: 0 }, expires: { type: Date, required: true } }, { collection: 'rateLimits' })
limits.index({ expires: 1 }, { expireAfterSeconds: 0 })
export const RateLimits = model('RateLimit', limits)

let connection: Promise<typeof mongoose> | undefined

export function connect() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI chưa được cấu hình.')
  // Atlas DNS/TLS negotiation can take several seconds on a cold Vercel instance.
  // Keep the connection alive across warm invocations while giving cold starts
  // enough time to select a server before the API returns a transient 503.
  connection ??= mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000, connectTimeoutMS: 10_000, maxPoolSize: 8 })
    .then(async (db) => {
  await Promise.all([Users, Employees, AttendanceRows, ManualAttendanceRows, SalarySettings, PayrollStatuses, PayrollPlans, UserSettings, SyncLogs, RateLimits].map((entry) => entry.init()))
      return db
    })
    .catch((error: unknown) => {
      connection = undefined
      throw error
    })
  return connection
}
