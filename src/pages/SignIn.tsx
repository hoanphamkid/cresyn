import { Eye, EyeOff, KeyRound, LockKeyhole, UserRound } from 'lucide-react'
import { useState } from 'react'
import { Brand, ErrorBlock } from '../components/ui'
import { api } from '../services/api'

export function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  return <main className="login">
    <section className="login-hero"><Brand />
      <div className="login-intro"><h2>Bảng công<br />của bạn</h2><p>Xem ca làm, giờ chấm công và thu nhập dự kiến.</p></div>
    </section>
    <section className="login-body"><div className="panel login-form">
      <span className="metric-icon tone-green"><LockKeyhole size={22} /></span><h1>{register ? 'Tạo tài khoản' : 'Đăng nhập'}</h1>
      <p>{register ? 'Dùng email và mã mời đã được cấp cho bạn.' : 'Dùng mật khẩu bạn đã tạo cho Cresyn Work.'}</p>
      <form key={String(register)} onSubmit={async (event) => {
        event.preventDefault()
        if (busy) return
        setBusy(true)
        setError('')
        const fields = new FormData(event.currentTarget)
        const password = fields.get('password')
        const data = register ? { email: fields.get('email'), password, invite: fields.get('invite') }
          : { identifier: fields.get('identifier'), password, remember: fields.has('remember') }
        try { await api(register ? '/auth/register' : '/auth/login', { method: 'POST', data }); await onSignedIn() }
        catch (error) { setError((error as Error).message) }
        finally { setBusy(false) }
      }}>
        <div className="login-field"><label htmlFor="login-id">{register ? 'Email' : 'Tên đăng nhập'}</label>
          <div className="login-input"><UserRound size={18} aria-hidden="true" />
            <input id="login-id" type={register ? 'email' : 'text'} name={register ? 'email' : 'identifier'} placeholder={register ? 'ten@congty.com' : 'Mã nhân viên hoặc email'}
              autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} /></div></div>
        <div className="login-field"><label htmlFor="login-password">Mật khẩu</label>
          <div className="login-input login-password"><KeyRound size={18} aria-hidden="true" />
            <input id="login-password" type={showPassword ? 'text' : 'password'} name="password" autoComplete={register ? 'new-password' : 'current-password'}
              autoCapitalize="none" spellCheck={false} required minLength={register ? 12 : 1} maxLength={128} placeholder={register ? 'Ít nhất 12 ký tự' : 'Nhập mật khẩu'} />
            <button className="icon-btn" type="button" aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
        {register && <label>Mã mời<input name="invite" spellCheck={false} required maxLength={2000} placeholder="Dán mã mời của bạn" /></label>}
        {!register && <label className="login-remember"><input type="checkbox" name="remember" /> Ghi nhớ đăng nhập</label>}
        {error && <ErrorBlock error={error} />}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang xử lý' : register ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
      </form>
      <button className="text-btn" disabled={busy} onClick={() => { setRegister(!register); setError(''); setShowPassword(false) }}>{register ? 'Quay lại đăng nhập' : 'Tôi có mã mời'}</button>
    </div><footer>Cresyn Work · Ứng dụng chấm công cá nhân độc lập</footer></section>
  </main>
}
