import { z } from 'zod'
import { paidShiftKinds, totalPaidShifts } from './paidShifts.js'

export const dateSchema = z.iso.date()
export const employeeIdSchema = z.string().trim().regex(/^[\p{L}\d_-]{1,64}$/u, 'Mã nhân viên không hợp lệ')
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/)
const manualClock = z.string().transform((value) => value.length === 5 ? `${value}:00` : value).pipe(clock)
export const manualAttendanceSchema = z.object({
  shiftCode: z.enum(['8H_THAYDOI', '20H_THAYDOI']).nullable().optional(),
  checkIn: manualClock.nullable().optional(), checkOut: manualClock.nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0)
export type ManualAttendanceInput = z.infer<typeof manualAttendanceSchema>
const blank = (value: unknown) => typeof value === 'string' ? value.trim() || null : value
export const attendanceSchema = z.object({
  employeeId: employeeIdSchema,
  fullName: z.string().trim().min(1).max(160),
  date: dateSchema,
  weekday: z.preprocess(blank, z.string().max(30).nullable()),
  shiftCode: z.preprocess(blank, z.string().max(80).nullable()),
  checkIn: z.preprocess(blank, clock.nullable()),
  checkOut: z.preprocess(blank, clock.nullable()),
}).strict()

export const importSchema = z.array(attendanceSchema).min(1).max(4000)
const money = z.number().int().min(0).max(100000000)
export const salarySchema = z.object({
  day: money, night: money, sunday: money, overtimeRate: money,
  overtimeAfter: z.number().min(0).max(24), breakMinutes: z.number().int().min(0).max(720),
  allowance: money, bonus: money, deduction: money,
}).strict()
const paidShiftCount = z.number().int().min(0).max(366)
const paidShiftsShape = z.object({
  expected: paidShiftCount.min(1),
  rates: z.record(z.enum(paidShiftKinds), money),
  counts: z.record(z.enum(paidShiftKinds), paidShiftCount),
}).strict()
export type PaidShiftsSettings = z.infer<typeof paidShiftsShape>
export type ShiftRates = PaidShiftsSettings['rates']
export const paidShiftsSchema = z.union([
  paidShiftsShape.refine((value) => totalPaidShifts(value).count <= value.expected),
  paidShiftsShape.pick({ rates: true }),
])
export const settingsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']), salary: salarySchema, paidShifts: paidShiftsSchema.optional(),
  payrollStartDate: dateSchema.refine((date) => date >= '1901-01-01' && date <= '9998-12-31').nullable().optional(),
}).strict()

export type Attendance = z.infer<typeof attendanceSchema>
export type Settings = z.infer<typeof settingsSchema>
export type SalarySettings = z.infer<typeof salarySchema>
