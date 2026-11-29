import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { addMonths, defaultSalary, localDate, monthRange, summarize, TIMEZONE } from '../../shared/attendance.js'
import { estimateMonthPay, groupPayrollDays } from '../../shared/payrollGroups.js'
import { dateSchema, employeeIdSchema, manualAttendanceSchema, settingsSchema } from '../../shared/schemas.js'
import { liveConfig } from '../config/runtime.js'
import { authenticate, emailSchema, expiredSession, hashPassword, HttpError, passwordSchema, rateLimit, readInvite, requireOrigin, sessionCookie, verifyPassword } from '../middleware/auth.js'
import { AttendanceRows, connect, Employees, ManualAttendanceRows, PayrollPlans, PayrollStatuses, SalarySettings, SyncLogs, Users, UserSettings } from '../models/database.js'
import { AttendanceInputError, ImportAttendanceProvider, type Owner } from '../providers/attendance.js'
import { cache, deletePersonalData, importRows, syncAttendance, syncStatus } from './sync.js'
import { saveManualAttendance } from './manualAttendance.js'
import { payrollSelections, precedingPayrollWeeks } from './payroll.js'

const MAX_BODY = 1_500_000
const loginPassword = z.string().min(1).max(128)
const loginSchema = z.union([
  z.object({ identifier: z.string().trim().pipe(z.union([emailSchema, employeeIdSchema])),
    password: loginPassword, remember: z.boolean().default(false) }).strict(),
  z.object({ email: emailSchema, password: loginPassword }).strict()
    .transform(({ email, password }) => ({ identifier: email, password, remember: true })),
])
const registerSchema = z.object({ email: emailSchema, password: passwordSchema, invite: z.string().min(1).max(2000) }).strict()
const changeSchema = z.object({ current: z.string().min(1).max(128), password: passwordSchema }).strict()
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).refine((month) => month >= '1901-01' && month <= '9998-12')
const payrollStatusSchema = z.object({ month: monthSchema, groupNumber: z.number().int().min(1).max(200), status: z.enum(['received', 'held']) }).strict()
const payrollPlanSchema = z.object({ month: monthSchema, groupNumber: z.number().int().min(1).max(200),
  dates: z.array(dateSchema).max(31).refine((dates) => new Set(dates).size === dates.length),
}).strict().refine((input) => input.dates.every((date) => date.startsWith(`${input.month}-`)))

function json(body: unknown, status = 200, cookie?: string) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    ...(cookie ? { 'Set-Cookie': cookie } : {}) } })
}

async function body(request: Request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new HttpError(415, 'Yêu cầu phải ở định dạng JSON.')
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new HttpError(413, 'Tệp vượt quá 1,5 MB.')
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError(400, 'Thiếu nội dung JSON.')
  const decoder = new TextDecoder()
  let length = 0
  let text = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > MAX_BODY) {
      await reader.cancel()
      throw new HttpError(413, 'Tệp vượt quá 1,5 MB.')
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode()) as unknown
  } catch {
    throw new HttpError(400, 'JSON không hợp lệ.')
  }
}

function requestedMonth(url: URL) {
  return monthSchema.parse(url.searchParams.get('month') ?? localDate().slice(0, 7))
}

function dateFilter(url: URL) {
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')
  if (!from && !to) return monthRange(requestedMonth(url))
  const range = { from: dateSchema.parse(from), to: dateSchema.parse(to) }
  if (range.from > range.to) throw new HttpError(400, 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
  return range
}

async function attendanceOwner(url: URL, owner: Owner, authorized: Owner['userId'][]) {
  const requested = url.searchParams.get('employeeId')
  if (requested === null) return owner
  const employeeId = employeeIdSchema.parse(requested)
  if (employeeId === owner.employeeId) return owner
  const target = await Employees.findOne({ userId: { $in: authorized }, employeeId })
    .select('userId employeeId -_id').lean()
  if (!target) throw new HttpError(404, 'Không tìm thấy nhân viên trong phạm vi được cấp quyền.')
  return target
}

async function settings(userId: Owner['userId']) {
  const [theme, salary] = await Promise.all([UserSettings.findOne({ userId }).lean(), SalarySettings.findOne({ userId }).lean()])
  return settingsSchema.parse({ theme: theme?.theme ?? 'system', salary: { ...defaultSalary, ...salary?.values },
    paidShifts: salary?.paidShifts, payrollStartDate: salary?.payrollStartDate })
}

function safeCompare(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function cron(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !safeCompare(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) throw new HttpError(401, 'Yêu cầu không được xác thực.')
  if (!liveConfig().enabled) return json({ outcome: 'disabled' })
  const now = new Date()
  await connect()
  const owner = await Employees.findOne({ autoSync: true, leaseUntil: { $lte: now }, retryAfter: { $lte: now } })
    .sort({ lastAttempt: 1 }).select('userId employeeId -_id').lean()
  return json({ outcome: owner ? await syncAttendance({ userId: owner.userId, employeeId: owner.employeeId }) : 'waiting' })
}

export async function handleApi(request: Request) {
  try {
    const url = new URL(request.url)
    const path = url.pathname === '/api' || url.pathname === '/api/' || url.pathname === '/api/dispatch'
      ? `/${url.searchParams.get('route')?.replace(/^\//, '') ?? ''}` : url.pathname.replace(/^\/api(?=\/)/, '')
    const route = `${request.method} ${path}`
    if (route === 'GET /cron/sync') return await cron(request)
    if (request.method !== 'GET') requireOrigin(request)
    const db = await connect()

    if (route === 'POST /auth/login' || route === 'POST /auth/register') {
      const client = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'local'
      await rateLimit(`auth:${client}`, 45, 15 * 60_000)
      const input = await body(request)
      if (route === 'POST /auth/register') {
        const { invite, email, password } = registerSchema.parse(input)
        const claim = await readInvite(invite)
        if (claim.email !== email) throw new HttpError(403, 'Email không khớp với mã mời.')
        const passwordHash = await hashPassword(password)
        const user = await db.connection.transaction(async (session) => {
          const [created] = await Users.create([{ email, employeeId: claim.employeeId, passwordHash }], { session })
          await Employees.create([{ userId: created._id, employeeId: claim.employeeId }], { session })
          return created
        }).catch((error: { code?: number }) => {
          if (error.code === 11000) throw new HttpError(409, 'Email hoặc mã nhân viên đã được đăng ký.')
          throw error
        })
        return json({ ok: true }, 201, await sessionCookie(user, false))
      }
      const { identifier, password, remember } = loginSchema.parse(input)
      const user = await Users.findOne(identifier.includes('@') ? { email: identifier } : { employeeId: identifier })
      await rateLimit(`login:${user?.email ?? identifier}`, 10, 15 * 60_000)
      if (!await verifyPassword(password, user?.passwordHash) || !user) throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu chưa đúng.')
      return json({ ok: true }, 200, await sessionCookie(user, remember))
    }

    const { user, remember } = await authenticate(request)
    const owner = { userId: user._id, employeeId: user.employeeId }
    await rateLimit(`account:${user.id}`, 240, 60_000)

    switch (route) {
      case 'POST /auth/logout':
        await Users.updateOne({ _id: user._id }, { $inc: { sessionVersion: 1 } })
        return json({ ok: true }, 200, expiredSession())
      case 'PUT /auth/password': {
        await rateLimit(`password:${user.id}`, 8, 15 * 60_000)
        const credentials = changeSchema.parse(await body(request))
        if (!await verifyPassword(credentials.current, user.passwordHash)) throw new HttpError(403, 'Mật khẩu hiện tại chưa đúng.')
        const passwordHash = await hashPassword(credentials.password)
        const changed = await Users.findOneAndUpdate({ _id: user._id, sessionVersion: user.sessionVersion },
          { $set: { passwordHash }, $inc: { sessionVersion: 1 } }, { returnDocument: 'after' })
        if (!changed) throw new HttpError(409, 'Phiên tài khoản đã thay đổi. Vui lòng đăng nhập lại.')
        return json({ ok: true }, 200, await sessionCookie(changed, remember))
      }
      case 'GET /profile': {
        const [employee, latest, latestManual] = await Promise.all([Employees.findOne(owner).lean(),
          AttendanceRows.findOne(owner).sort({ date: -1 }).select('date -_id').lean(),
          ManualAttendanceRows.findOne(owner).sort({ date: -1 }).select('date -_id').lean()])
        const latestDate = [latest?.date ?? '', latestManual?.date ?? ''].sort().at(-1) || null
        return json({ email: user.email, employeeId: user.employeeId, fullName: employee?.fullName ?? null, latestDate })
      }
      case 'GET /attendance/employees': {
        const employees = await Employees.find({ userId: { $in: [owner.userId, ...user.attendanceAccess] } })
          .select('employeeId fullName -_id').sort({ employeeId: 1 }).lean()
        return json({ employees })
      }
      case 'GET /attendance': {
        const target = await attendanceOwner(url, owner, user.attendanceAccess)
        const query = { ...target, ...dateFilter(url) }
        const rows = owner.userId.equals(target.userId) ? await cache.getAttendanceView(query) : await cache.getAttendance(query)
        return json({ rows })
      }
      case 'GET /dashboard': {
        const month = requestedMonth(url)
        const today = localDate()
        const previousDay = new Date(`${today}T00:00:00Z`)
        previousDay.setUTCDate(previousDay.getUTCDate() - 1)
        const [rows, config, sync, recent] = await Promise.all([
          cache.getAttendanceView({ ...owner, ...monthRange(month) }), settings(owner.userId), syncStatus(owner),
          cache.getAttendanceView({ ...owner, from: previousDay.toISOString().slice(0, 10), to: today }),
        ])
        const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format()
        const now = Date.parse(`${today}T${localTime}Z`)
        const current = recent.reverse().find((row) => {
          if (!row.checkIn || row.checkOut) return false
          const elapsed = now - Date.parse(`${row.date}T${row.checkIn}Z`)
          return elapsed >= 0 && elapsed <= 16 * 3_600_000
        }) ?? null
        const latestIn = rows.findLast((row) => row.checkIn)
        const latestOut = rows.findLast((row) => row.checkOut)
        return json({ rows, summary: summarize(rows), salary: estimateMonthPay(rows, month, config).estimate, sync, current,
          latest: { checkIn: latestIn ? { date: latestIn.date, time: latestIn.checkIn } : null,
            checkOut: latestOut ? { date: latestOut.date, time: latestOut.checkOut } : null } })
      }
      case 'GET /statistics': {
        const month = requestedMonth(url)
        const start = addMonths(month, -5)
        const [rows, config, sync] = await Promise.all([
          cache.getAttendanceView({ ...owner, from: monthRange(start).from, to: monthRange(month).to }), settings(owner.userId), syncStatus(owner),
        ])
        return json({ months: Array.from({ length: 6 }, (_, index) => {
          const item = addMonths(start, index)
          const entries = rows.filter((row) => row.date.startsWith(item))
          return { month: item, ...summarize(entries), salary: entries.length ? estimateMonthPay(entries, item, config).estimate.total : null }
        }), sync })
      }
      case 'GET /salary': {
        const month = requestedMonth(url)
        const [rows, config, statuses, plan] = await Promise.all([cache.getAttendanceView({ ...owner, ...monthRange(month) }), settings(owner.userId),
          PayrollStatuses.find({ userId: owner.userId, month }).select('groupNumber status -_id').lean(), PayrollPlans.findOne({ userId: owner.userId, month }).lean()])
        const statusByGroup = new Map(statuses.map((item) => [item.groupNumber, item]))
        const selections = payrollSelections(plan, estimateMonthPay(rows, month, config))
        const weekOffset = await precedingPayrollWeeks(owner, month, config.payrollStartDate)
        const selectedDates = new Set(selections.flatMap((group) => group.dates))
        const pay = estimateMonthPay(rows.filter((row) => selectedDates.has(row.date)), month, config)
        return json({ estimate: pay.estimate, config: config.salary, nextWeekNumber: weekOffset + selections.length + 1,
          groups: groupPayrollDays(pay, config, selections).map((group, index) => ({
          ...group, weekNumber: weekOffset + index + 1, status: statusByGroup.get(group.number)?.status ?? 'held',
        })) })
      }
      case 'PUT /salary/status': {
        const input = payrollStatusSchema.parse(await body(request))
        await PayrollStatuses.updateOne({ userId: owner.userId, month: input.month, groupNumber: input.groupNumber }, { $set: { status: input.status } }, { upsert: true })
        return json({ ok: true, ...input })
      }
      case 'PUT /salary/plan': {
        const input = payrollPlanSchema.parse(await body(request))
        await db.connection.transaction(async (session) => {
          // Serialize changes across weeks, settings and personal-data deletion.
          await Employees.updateOne(owner, { $set: { settingsUpdated: new Date() } }, { session })
          const config = await settings(owner.userId)
          const rows = await cache.getAttendanceView({ ...owner, ...monthRange(input.month) })
          const pay = estimateMonthPay(rows, input.month, config)
          const plan = await PayrollPlans.findOne({ userId: owner.userId, month: input.month }).session(session).lean()
          const groups = payrollSelections(plan, pay)
          const available = new Set(pay.entries.map((row) => row.date))
          if (input.dates.some((date) => !available.has(date))) throw new HttpError(400, 'Chỉ chọn ngày trong bảng công kể từ ngày bắt đầu tính lương.')
          const previous = new Set(groups.filter((group) => group.number < input.groupNumber).flatMap((group) => group.dates))
          if (input.dates.some((date) => previous.has(date))) throw new HttpError(409, 'Ngày đã thuộc tuần trước. Vui lòng chọn ngày khác.')
          let target = groups.find((group) => group.number === input.groupNumber)
          if (!target) {
            if (input.groupNumber !== Math.max(0, ...groups.map((group) => group.number)) + 1) throw new HttpError(400, 'Tuần không hợp lệ. Vui lòng tải lại trang.')
            target = { number: input.groupNumber, dates: [] }
            groups.push(target)
          }
          target.dates = [...input.dates].sort()
          // A day moved into this week must no longer count in a later week.
          for (const group of groups) if (group.number > input.groupNumber) group.dates = group.dates.filter((date) => !input.dates.includes(date))
          await PayrollPlans.updateOne({ userId: owner.userId, month: input.month }, {
            $set: { groups }, $unset: { groupSize: '', dates: '' },
          }, { upsert: true, session })
        })
        return json({ ok: true, ...input })
      }
      case 'GET /sync/status':
        return json(await syncStatus(owner))
      case 'POST /attendance/import': {
        await rateLimit(`import:${user.id}`, 12, 60_000)
        const rows = await new ImportAttendanceProvider(await body(request)).getAttendance(owner)
        await importRows(owner, rows)
        return json({ count: rows.length, latestDate: rows.at(-1)?.date })
      }
      case 'POST /sync': {
        await rateLimit(`sync:${user.id}`, 12, 60_000)
        const input = z.object({ mode: z.enum(['manual', 'open']) }).strict().parse(await body(request))
        const outcome = await syncAttendance(owner, input.mode === 'manual')
        return json({ outcome, sync: await syncStatus(owner) })
      }
      case 'GET /settings':
        return json(await settings(owner.userId))
      case 'PUT /settings': {
        const input = settingsSchema.parse(await body(request))
        await db.connection.transaction(async (session) => {
          await Employees.updateOne(owner, { $set: { settingsUpdated: new Date() } }, { session })
          await UserSettings.updateOne({ userId: owner.userId }, { $set: { theme: input.theme } }, { upsert: true, session })
          await SalarySettings.updateOne({ userId: owner.userId }, { $set: { values: input.salary,
            ...(input.paidShifts && { paidShifts: input.paidShifts }),
            ...(input.payrollStartDate !== undefined && { payrollStartDate: input.payrollStartDate }) } }, { upsert: true, session })
        })
        return json(await settings(owner.userId))
      }
      case 'GET /personal/export': {
        const [rows, manualAttendance, config, history, payrollPlans, payrollStatuses] = await Promise.all([cache.getAttendance(owner), cache.getManualAttendance(owner), settings(owner.userId),
          SyncLogs.find({ userId: owner.userId }).select('source status count time -_id').sort({ time: -1 }).lean(),
          PayrollPlans.find({ userId: owner.userId }).select('month groups groupSize dates -_id').lean(),
          PayrollStatuses.find({ userId: owner.userId }).select('month groupNumber status -_id').lean()])
        return json({ account: { email: user.email, employeeId: owner.employeeId }, attendance: rows, manualAttendance, settings: config, history, payrollPlans, payrollStatuses })
      }
      case 'DELETE /personal/data':
        await deletePersonalData(owner)
        return json({ ok: true })
      default: {
        const manual = route.match(/^PUT \/attendance\/([^/]+)\/manual$/)
        if (manual) {
          const employeeId = url.searchParams.get('employeeId')
          if (employeeId !== null && employeeId !== owner.employeeId) throw new HttpError(403, 'Bạn chỉ có thể nhập tay bảng công của mình.')
          const date = dateSchema.parse(manual[1])
          await saveManualAttendance(owner, date, manualAttendanceSchema.parse(await body(request)))
          return json({ ok: true })
        }
        const match = route.match(/^GET \/attendance\/([^/]+)$/)
        if (!match) throw new HttpError(404, 'Không tìm thấy đường dẫn.')
        const date = dateSchema.parse(match[1])
        const target = await attendanceOwner(url, owner, user.attendanceAccess)
        const query = { ...target, from: date, to: date }
        const [row] = owner.userId.equals(target.userId) ? await cache.getAttendanceView(query) : await cache.getAttendance(query)
        return json({ row: row ?? null })
      }
    }
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status)
    if (error instanceof AttendanceInputError) return json({ error: error.message }, 422)
    if (error instanceof z.ZodError) return json({ error: error.issues.some((issue) => issue.path[0] === 'password') ? 'Mật khẩu cần từ 12 đến 128 ký tự.' : 'Dữ liệu yêu cầu không hợp lệ.' }, 400)
    // Keep deployment failures diagnosable without logging credentials or personal data.
    console.error('API unavailable', { errorType: error instanceof Error ? error.name : 'UnknownError' })
    return json({ error: 'Dịch vụ tạm thời không khả dụng. Kiểm tra cấu hình máy chủ rồi thử lại.' }, 503)
  }
}
