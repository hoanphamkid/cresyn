import { readFile } from 'node:fs/promises'
import { createInvite } from './middleware/auth.js'

const [employeeId, email] = process.argv.slice(2)
if (!employeeId || !email) {
  process.stderr.write('Cách dùng: npm run invite -- <mã-nhân-viên> <email>\n')
  process.exitCode = 1
} else {
  process.env.AUTH_SECRET ||= (await readFile('.local/auth-secret', 'utf8')).trim()
  process.stdout.write(`${await createInvite(employeeId, email)}\n`)
}
