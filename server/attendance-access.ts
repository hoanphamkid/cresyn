import { readFile } from 'node:fs/promises'
import mongoose from 'mongoose'
import { employeeIdSchema } from '../shared/schemas.js'
import { localMongoUriPath } from './config/runtime.js'
import { emailSchema } from './middleware/auth.js'
import { connect, Users } from './models/database.js'

const [action, rawEmail, rawEmployeeId, local, ...extra] = process.argv.slice(2)
const email = emailSchema.safeParse(rawEmail)
const employeeId = employeeIdSchema.safeParse(rawEmployeeId)

if ((action !== 'grant' && action !== 'revoke') || !email.success || !employeeId.success ||
    (local !== undefined && local !== '--local') || extra.length) {
  process.stderr.write('Cách dùng: npm run attendance-access -- <grant|revoke> <email-người-xem> <mã-nhân-viên> [--local]\n')
  process.exitCode = 1
} else {
  try {
    if (local === '--local') process.env.MONGODB_URI = (await readFile(localMongoUriPath, 'utf8')).trim()
    await connect()
    const viewer = await Users.findOne({ email: email.data }).select('_id').lean()
    const target = await Users.findOne({ employeeId: employeeId.data }).select('_id').lean()
    if (!viewer || !target) {
      process.stderr.write('Cả tài khoản người xem và tài khoản nhân viên phải được đăng ký trước.\n')
      process.exitCode = 1
    } else if (viewer._id.equals(target._id)) {
      process.stdout.write('Tài khoản luôn có quyền xem bảng công của mình.\n')
    } else {
      const update = action === 'grant' ? { $addToSet: { attendanceAccess: target._id } } : { $pull: { attendanceAccess: target._id } }
      await Users.updateOne({ _id: viewer._id }, update)
      process.stdout.write(action === 'grant' ? 'Đã cấp quyền xem bảng công.\n' : 'Đã thu hồi quyền xem bảng công.\n')
    }
  } catch {
    process.stderr.write(local === '--local' ? 'Không thể cập nhật quyền xem. Kiểm tra npm run dev:local đang chạy rồi thử lại.\n'
      : 'Không thể cập nhật quyền xem. Kiểm tra kết nối MongoDB và thử lại.\n')
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}
