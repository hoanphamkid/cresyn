import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useWork } from '../context/work'
import { useResource } from '../hooks/useResource'
import type { AttendanceEmployee } from '../types'
import { ErrorBlock } from './ui'

function searchable(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
}

export function EmployeePicker({ selectedId, onSelect, onClose }: {
  selectedId: string; onSelect: (employee: AttendanceEmployee) => void; onClose: () => void
}) {
  const { profile, version, refresh } = useWork()
  const modal = useRef<HTMLDialogElement>(null)
  const [search, setSearch] = useState('')
  const { data, error } = useResource<{ employees: AttendanceEmployee[] }>('/attendance/employees', version)
  const colleagues = data?.employees.filter((employee) => employee.employeeId !== profile.employeeId) ?? []
  const tokens = searchable(search.trim()).split(/\s+/)
  const matches = [profile, ...colleagues].filter((employee) => {
    const name = employee.employeeId === profile.employeeId ? `Bảng công của tôi ${employee.fullName ?? ''}` : employee.fullName ?? ''
    const label = searchable(`${name} ${employee.employeeId}`)
    return tokens.every((token) => label.includes(token))
  })

  useEffect(() => { modal.current?.showModal() }, [])

  return <dialog className="dialog employee-picker" ref={modal} onClose={onClose} aria-labelledby="employee-picker-title">
    <div className="dialog-head"><h2 id="employee-picker-title">Tra mã nhân viên</h2>
      <button type="button" className="icon-btn" aria-label="Đóng bộ lọc nhân viên" onClick={() => modal.current?.close()}><X size={20} /></button></div>
    <label className="employee-search">Tìm theo tên hoặc mã nhân viên
      <input type="search" autoFocus value={search} onChange={(event) => setSearch(event.target.value)} maxLength={160} placeholder="Nhập tên hoặc mã" />
    </label>
    {error && <ErrorBlock error={error} retry={refresh} />}
    {!data && !error && <p role="status">Đang tải danh sách nhân viên…</p>}
    {data && !colleagues.length && <p>Bạn chưa được cấp quyền xem bảng công của nhân viên khác.</p>}
    {data && !matches.length && <p role="status">Không có nhân viên phù hợp trong phạm vi được cấp quyền.</p>}
    <ul className="employee-options" aria-label="Nhân viên có thể xem">{matches.map(({ employeeId, fullName }) => <li key={employeeId}>
      <button type="button" className="employee-option" aria-current={selectedId === employeeId ? 'true' : undefined} onClick={() => {
        onSelect({ employeeId, fullName })
        modal.current?.close()
      }}><span><strong>{employeeId === profile.employeeId ? 'Bảng công của tôi' : fullName ?? 'Nhân viên'}</strong><small>Mã {employeeId}</small></span>
        {selectedId === employeeId && <Check size={18} aria-hidden="true" />}</button>
    </li>)}</ul>
  </dialog>
}
