import { Download, FileJson, LogOut, Monitor, Moon, Sun, Trash2, Upload, UserRound, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ErrorBlock, PageTitle, SyncHistory, SyncPanel } from '../components/ui'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import { api } from '../services/api'
import type { PersonalExport, Sync } from '../types'

const themes = [{ id: 'system', label: 'Tự động', icon: Monitor }, { id: 'light', label: 'Sáng', icon: Sun }, { id: 'dark', label: 'Tối', icon: Moon }] as const

export function Profile() {
  const { profile, settings, saveSettings, version, refresh, syncing, sync, logout } = useWork()
  const { data, error } = useResource<Sync>('/sync/status', version)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [working, setWorking] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const location = useLocation()
  useEffect(() => {
    if (location.hash === '#nhap-du-lieu') document.getElementById('nhap-du-lieu')?.scrollIntoView({ behavior: 'smooth' })
  }, [location.hash])

  async function action(run: () => Promise<void>, success = '') {
    setWorking(true); setActionError(''); setMessage('')
    try { await run(); if (success) setMessage(success) }
    catch (error) { setActionError((error as Error).message) }
    finally { setWorking(false) }
  }

  async function importFile() {
    if (!file) return
    await action(async () => {
      if (file.size > 1_500_000) throw new Error('Tệp vượt quá 1,5 MB.')
      let parsed: unknown
      try { parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, '')) }
      catch { throw new Error('Không đọc được JSON. Kiểm tra lại tệp chấm công.') }
      const result = await api<{ count: number; latestDate: string }>('/attendance/import', { method: 'POST', data: parsed })
      refresh(result.latestDate)
      setMessage(`Đã lưu ${result.count} bản ghi chấm công.`)
      setFile(null)
      if (input.current) input.current.value = ''
    })
  }

  async function exportData() {
    const data = await api<PersonalExport>('/personal/export')
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'cresyn-du-lieu-ca-nhan.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <><PageTitle title="Cá nhân" description="Quản lý tài khoản, dữ liệu chấm công và tùy chọn hiển thị." />
    <div className="balanced-grid profile-grid">
      <section className="panel padded"><div className="profile-summary"><span className="profile-avatar"><UserRound size={24} /></span><div><h2>{profile.fullName ?? 'Tài khoản cá nhân'}</h2><p>{profile.email}</p><p>Mã nhân viên · {profile.employeeId}</p></div></div>
        <button className="btn btn-secondary" aria-expanded={showPassword} onClick={() => setShowPassword(!showPassword)}>Đổi mật khẩu</button>
        {showPassword && <form className="compact-form" onSubmit={(event) => {
          event.preventDefault(); const fields = new FormData(event.currentTarget)
          void action(async () => { await api('/auth/password', { method: 'PUT', data: { current: fields.get('current'), password: fields.get('password') } }); setShowPassword(false) }, 'Đã đổi mật khẩu.')
        }}><label>Mật khẩu hiện tại<input type="password" name="current" autoComplete="current-password" required maxLength={128} /></label>
          <label>Mật khẩu mới<input type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label><button className="btn btn-primary" disabled={working}>Lưu mật khẩu</button></form>}
      </section>
      <section className="panel padded"><div className="section-head"><div><h2>Giao diện</h2><p>Chọn chế độ hiển thị phù hợp với thiết bị.</p></div></div>
        <div className="theme-options">{themes.map(({ id, label, icon: Icon }) => <button key={id} disabled={working} aria-pressed={settings.theme === id} className={settings.theme === id ? 'selected' : ''} onClick={() => void action(() => saveSettings({ ...settings, theme: id }), 'Đã lưu giao diện.')}><Icon size={19} />{label}</button>)}</div>
        <Link className="text-btn settings-link" to="/tien-luong"><Wallet size={17} /> Cài đặt tiền lương</Link></section>
      <section className="panel padded" id="nhap-du-lieu"><div className="section-head"><div><h2>Nhập dữ liệu JSON</h2><p>Chọn tệp JSON chấm công của mã nhân viên trên tài khoản.</p></div></div>
        <label className="file-picker"><FileJson size={22} /><span><strong>{file ? file.name : 'Chọn tệp chấm công'}</strong><small>JSON · tối đa 1,5 MB và 4.000 bản ghi</small></span><input ref={input} type="file" accept=".json,application/json" aria-label="Chọn tệp chấm công JSON" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
        <button className="btn btn-primary" disabled={working || !file} onClick={importFile}><Upload size={17} /> Nhập dữ liệu</button>
      </section>
      <section className="panel padded"><div className="section-head"><div><h2>Dữ liệu cá nhân</h2><p>Tải bản sao hoặc xóa bảng công, cài đặt và lịch sử đã lưu.</p></div></div>
        <div className="account-actions"><button className="btn btn-secondary" disabled={working} onClick={() => void action(exportData, 'Đã xuất dữ liệu cá nhân.')}><Download size={17} /> Xuất dữ liệu</button>
          <button className="btn btn-danger" disabled={working} onClick={() => dialog.current?.showModal()}><Trash2 size={17} /> Xóa dữ liệu</button></div>
      </section>
    </div>
    {message && <div className="notice notice-success" role="status">{message}</div>}{actionError && <ErrorBlock error={actionError} />}
    {error && <ErrorBlock error={error} retry={refresh} />}
    {data && <><SyncPanel sync={data} busy={syncing} onSync={sync} /><section className="panel padded"><div className="section-head"><div><h2>Lịch sử đồng bộ</h2><p>20 lần nhập và đồng bộ gần nhất</p></div></div><SyncHistory logs={data.logs} /></section></>}
    <button className="btn btn-secondary" onClick={() => void action(logout)} disabled={working}><LogOut size={17} /> Đăng xuất</button>
    <dialog ref={dialog} className="dialog"><form method="dialog"><h2>Xóa dữ liệu cá nhân?</h2><p>Thao tác này xóa bảng công, cấu hình lương và lịch sử đã lưu. Tài khoản vẫn có thể đăng nhập.</p><div className="dialog-actions"><button className="btn btn-secondary" autoFocus>Hủy</button><button type="button" className="btn btn-danger" onClick={() => {
      dialog.current?.close()
      void action(async () => { await api('/personal/data', { method: 'DELETE' }); refresh() }, 'Đã xóa dữ liệu cá nhân.')
    }}>Xóa dữ liệu</button></div></form></dialog>
  </>
}
