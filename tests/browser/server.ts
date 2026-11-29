import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { startDev } from '../../server/dev'
import { hashPassword } from '../../server/middleware/auth'
import { connect, Employees, Users } from '../../server/models/database'
import { importRows } from '../../server/services/sync'
import { lookupAttendance, lookupEmployee, lookupPassword, lookupViewer } from './employee-fixture'

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
process.env.PORT = '5174'
process.env.AUTH_SECRET = 'browser-test-secret-used-only-in-test'
process.env.MONGODB_URI = mongo.getUri('cresyn_browser')
process.env.CRESYN_LIVE_SYNC_ENABLED = 'false'
await connect()
const passwordHash = await hashPassword(lookupPassword)
const target = await Users.create({ ...lookupEmployee, passwordHash })
const viewer = await Users.create({ ...lookupViewer, passwordHash, attendanceAccess: [target._id] })
await Employees.create([{ userId: target._id, employeeId: target.employeeId }, { userId: viewer._id, employeeId: viewer.employeeId }])
await importRows({ userId: target._id, employeeId: target.employeeId }, [lookupAttendance])
await importRows({ userId: viewer._id, employeeId: viewer.employeeId }, [{ ...lookupAttendance,
  employeeId: viewer.employeeId, fullName: 'Nhân viên kiểm thử', checkIn: '08:02:00' }])
const server = await startDev()
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await server.close()
    await mongo.stop()
    process.exit(0)
  })
}
