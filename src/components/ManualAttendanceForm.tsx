import { useState } from 'react'
import { manualAttendanceFields, type AttendanceView, type ManualAttendanceField } from '../../shared/attendance'
import { api } from '../services/api'
import { ErrorBlock } from './ui'

export function editableAttendanceFields(row?: AttendanceView | null) {
  return manualAttendanceFields.filter((field) => !row?.[field] || row.manualFields?.includes(field))
}

export function ManualAttendanceForm({ date, row, fields, onSaved, onCancel }: {
  date: string; row: AttendanceView | null; fields: ManualAttendanceField[]; onSaved: () => void; onCancel: () => void
}) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  return <form className="manual-entry" onSubmit={async (event) => {
    event.preventDefault()
    if (saving) return
    setError('')
    const form = new FormData(event.currentTarget)
    const update = Object.fromEntries(fields.map((field) => [field, form.get(field) || null]))
    if (!row?.manualFields?.length && Object.values(update).every((value) => value === null)) {
      setError('Điền ít nhất một mục rồi lưu.')
      return
    }
    setSaving(true)
    try { await api(`/attendance/${date}/manual`, { method: 'PUT', data: update }); onSaved() }
    catch (error) { setError((error as Error).message) }
    finally { setSaving(false) }
  }}>
    <div className="manual-entry-fields">
      {fields.includes('shiftCode') && <label>Ca làm<select name="shiftCode" defaultValue={row?.shiftCode ?? ''}>
        <option value="">Chưa xác định</option><option value="8H_THAYDOI">Ca ngày</option><option value="20H_THAYDOI">Ca đêm</option>
      </select></label>}
      {fields.includes('checkIn') && <label>Giờ vào nhập tay<input type="time" step="1" name="checkIn" defaultValue={row?.checkIn ?? ''} /></label>}
      {fields.includes('checkOut') && <label>Giờ ra nhập tay<input type="time" step="1" name="checkOut" defaultValue={row?.checkOut ?? ''} /></label>}
    </div>
    {error && <ErrorBlock error={error} />}
    <div className="manual-entry-actions"><button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Hủy</button>
      <button className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu' : 'Lưu mục nhập tay'}</button></div>
  </form>
}
