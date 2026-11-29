import { access, readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { createInvite } from '../../server/middleware/auth'
import { importSchema } from '../../shared/schemas'
import { lookupAttendance, lookupPassword, lookupViewer } from './employee-fixture'

const email = 'mobile@example.test'
const password = 'browser-test-password'
const fallback = [
  { employeeId: 'QA-1', fullName: 'Nhân viên kiểm thử', date: '2026-11-13', weekday: 'Thứ sáu', shiftCode: '8H_THAYDOI', checkIn: '07:52:00', checkOut: '16:05:00' },
  { employeeId: 'QA-1', fullName: 'Nhân viên kiểm thử', date: '2026-11-14', weekday: 'Thứ bảy', shiftCode: '20H_THAYDOI', checkIn: '19:51:00', checkOut: '08:00:00' },
  { employeeId: 'QA-1', fullName: 'Nhân viên kiểm thử', date: '2026-11-15', weekday: 'Chủ nhật', shiftCode: '8H_THAYDOI', checkIn: null, checkOut: null },
]

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test('imports valid attendance and navigates all five screens on iPhone WebKit', async ({ page, request }) => {
  process.env.AUTH_SECRET = 'browser-test-secret-used-only-in-test'
  const file = process.env.CRESYN_TEST_IMPORT_PATH
  const input: unknown = file ? JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) : fallback
  const rows = importSchema.parse(input)
  const invite = await createInvite(rows[0].employeeId, email)
  for (const path of ['/private-data/cresyn-attendance.json', '/.local/auth-secret']) {
    if (await access(`.${path}`).then(() => true, () => false)) expect((await request.get(path)).status()).toBe(403)
  }
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Tôi có mã mời' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password)
  await page.getByLabel('Mã mời').fill(invite)
  await page.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' })
  await navigation.getByRole('link', { name: 'Cá nhân' }).click()
  await page.getByLabel('Chọn tệp chấm công JSON').setInputFiles({ name: 'cresyn-attendance.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input)) })
  await page.getByRole('button', { name: 'Nhập dữ liệu' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Đã lưu ${rows.length} bản ghi` })).toBeVisible()
  await navigation.getByRole('link', { name: 'Trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Nhịp làm việc' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Đồng bộ ngay' })).toBeDisabled()
  await noOverflow(page)

  await navigation.getByRole('link', { name: 'Bảng công' }).click()
  await page.getByRole('button', { name: 'Tra mã nhân viên' }).click()
  await expect(page.getByText('Bạn chưa được cấp quyền xem bảng công của nhân viên khác.')).toBeVisible()
  await page.getByRole('button', { name: 'Đóng bộ lọc nhân viên' }).click()
  const recent = rows.filter((row) => row.date.startsWith(rows.at(-1)!.date.slice(0, 7)))
  const recentNight = recent.find((row) => row.shiftCode === '20H_THAYDOI' && row.checkIn && row.checkOut)!
  const [year, month, day] = recentNight.date.split('-')
  await page.getByRole('button', { name: `${day}/${month}/${year}, Ca đêm` }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(recentNight.checkIn!, { exact: true })).toBeVisible()
  await expect(dialog.getByText(recentNight.checkOut!, { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Đóng chi tiết' }).click()
  await page.getByLabel('Lọc ca').selectOption('missing')
  await expect(page.getByRole('button', { name: `${day}/${month}/${year}, Ẩn bởi bộ lọc` })).toBeDisabled()
  await page.getByRole('button', { name: 'Danh sách' }).click()
  await expect(page.locator('.attendance-line').first()).toBeVisible()
  await page.getByLabel('Lọc ca').selectOption('all')
  await page.getByRole('button', { name: 'Khoảng ngày' }).click()
  await page.getByLabel('Từ ngày').fill(recentNight.date)
  await page.getByLabel('Đến ngày').fill(recentNight.date)
  await page.getByRole('button', { name: 'Áp dụng' }).click()
  await expect(page.locator('.attendance-line')).toHaveCount(1)
  await noOverflow(page)

  await navigation.getByRole('link', { name: 'Tiền lương' }).click()
  await expect(page.getByRole('heading', { name: 'Lương dự kiến' })).toBeVisible()
  await expect(page.getByText('Công được thanh toán', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cách tính lương' }).click()
  if (!file) await page.getByLabel('Ngày bắt đầu tính lương').fill('2026-11-13')
  await page.getByLabel('Tiền ca đêm').fill('250000')
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click()
  await expect(page.getByText('Đã lưu cách tính lương.')).toBeVisible()
  await page.getByLabel('Ca đêm dài').fill('400000')
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click()
  await expect(page.getByText('Đã lưu cách tính lương.')).toBeVisible()
  if (!file) {
    await expect(page.locator('.total-pay')).toHaveText('400.000 ₫')
    const week = page.locator('.payroll-group').first()
    await expect(week.getByRole('heading', { name: 'Tuần 1' })).toBeVisible()
    await expect(week.locator('time')).toHaveText(['Ngày 13/11', 'Ngày 14/11', 'Ngày 15/11'])
    await expect(week.locator('header strong')).toHaveText('400.000 ₫')
  }
  await noOverflow(page)

  await navigation.getByRole('link', { name: 'Thống kê' }).click()
  await expect(page.getByRole('heading', { name: 'Chấm công theo tháng' })).toBeVisible()
  await noOverflow(page)

  await navigation.getByRole('link', { name: 'Cá nhân' }).click()
  await page.getByRole('button', { name: 'Tối', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await noOverflow(page)
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await page.getByLabel('Tên đăng nhập').fill(email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('heading', { name: 'Cá nhân', exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.setViewportSize({ width: 1440, height: 900 })
  await navigation.getByRole('link', { name: 'Trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Nhịp làm việc' })).toBeVisible()
  await noOverflow(page)
  expect(errors).toEqual([])
})

test('remembers employee-code login and opens authorized attendance on iPhone', async ({ page, request }) => {
  expect((await request.head('/factory-login.jpg')).ok()).toBe(true)
  await page.goto('/bang-cong')
  await page.getByLabel('Tên đăng nhập').fill(lookupViewer.employeeId)
  const passwordField = page.getByLabel('Mật khẩu', { exact: true })
  await passwordField.fill(lookupPassword)
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click()
  await expect(passwordField).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Ẩn mật khẩu' }).click()
  await expect(passwordField).toHaveAttribute('type', 'password')
  const remember = page.getByRole('checkbox', { name: 'Ghi nhớ đăng nhập' })
  await expect(remember).not.toBeChecked()
  await remember.check()
  await noOverflow(page)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('button', { name: 'Tra mã nhân viên' }).click()
  const session = (await page.context().cookies()).find((cookie) => cookie.name === 'cresyn_session')
  expect(session?.expires).toBeGreaterThan(Math.floor(Date.now() / 1000) + 6 * 86400)
  const picker = page.getByRole('dialog', { name: 'Tra mã nhân viên' })
  const search = picker.getByRole('searchbox')
  const option = picker.getByRole('button', { name: `${lookupAttendance.fullName} Mã ${lookupAttendance.employeeId}` })
  await search.fill('dang anh')
  await expect(option).toBeVisible()
  await search.fill('TEST-999')
  await expect(picker.getByText('Không có nhân viên phù hợp', { exact: false })).toBeVisible()
  await search.fill('test-002')
  await option.click()
  await expect(picker).toBeHidden()
  const filter = page.getByRole('region', { name: 'Bộ lọc nhân viên' })
  await expect(filter.getByText(lookupAttendance.fullName)).toBeVisible()

  await page.getByRole('button', { name: '14/11/2026, Ca ngày' }).click()
  const detail = page.getByRole('dialog', { name: '14/11/2026' })
  await expect(detail.getByText(lookupAttendance.checkIn, { exact: true })).toBeVisible()
  await expect(detail.getByText(lookupAttendance.fullName, { exact: false })).toBeVisible()
  await expect(detail.getByText('Lương ca dự kiến')).toHaveCount(0)
  await expect(detail.getByRole('button', { name: 'Nhập tay', exact: true })).toHaveCount(0)
  await detail.getByRole('button', { name: 'Đóng chi tiết' }).click()
  await noOverflow(page)

  await filter.getByRole('button', { name: 'Tra mã nhân viên' }).click()
  await picker.getByRole('button', { name: 'Bảng công của tôi', exact: false }).click()
  await expect(picker).toBeHidden()
  await expect(filter.getByText('Bảng công của tôi')).toBeVisible()
  await page.getByRole('button', { name: '14/11/2026, Ca ngày' }).click()
  await expect(detail.getByText('08:02:00', { exact: true })).toBeVisible()
  await detail.getByRole('button', { name: 'Đóng chi tiết' }).click()
  await expect(detail).toBeHidden()

  await page.getByRole('button', { name: '15/11/2026, Chưa có dữ liệu' }).click()
  const manual = page.getByRole('dialog', { name: '15/11/2026' })
  await manual.getByRole('button', { name: 'Nhập tay', exact: true }).click()
  await manual.getByLabel('Ca làm').selectOption('20H_THAYDOI')
  await manual.getByLabel('Giờ vào nhập tay').fill('19:50:00')
  await manual.getByLabel('Giờ ra nhập tay').fill('08:02:00')
  await manual.getByRole('button', { name: 'Lưu mục nhập tay' }).click()
  await expect(manual.getByText('Đã lưu mục nhập tay.')).toBeVisible()
  await expect(manual.locator('.manual-badge')).toHaveCount(3)
  await expect(manual.getByText('12 giờ 12 phút', { exact: true })).toBeVisible()
  await manual.getByRole('button', { name: 'Đóng chi tiết' }).click()
  await expect(page.getByRole('button', { name: '15/11/2026, Ca đêm' })).toBeVisible()
})
