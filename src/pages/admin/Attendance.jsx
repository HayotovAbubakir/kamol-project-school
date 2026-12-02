import { useState } from 'react'
import { Badge, PageHeader } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { isHoliday } from '../../../shared/leave.js'
import { useLanguage } from '../../context/LanguageContext'
import { attendanceArrivedAt, formatDateTime, humanizeAttendanceNote, todayISO } from '../../lib/utils'
import AttendanceSourceTag from '../../components/face/AttendanceSourceTag.jsx'
import { useSiteFaceLabels } from '../../components/face/useSiteFaceLabels.js'
import { faceApi } from '../../lib/faceApi.js'
import { FACE_ID_ENABLED } from '../../lib/faceFeature.js'
import { translate as tr } from '../../i18n/runtime'

const STATUS_KEYS = {
  present: 'admin.status.present',
  late: 'admin.status.late',
  absent: 'admin.status.absent',
  excused: 'admin.status.excused',
}

export default function AdminAttendance() {
  const { user } = useAuth()
  const { data, refresh, saveHoliday, deleteHoliday } = useData()
  const { t } = useLanguage()
  const faceLabels = useSiteFaceLabels()
  const [date, setDate] = useState(todayISO())
  const [finalizing, setFinalizing] = useState(false)
  const [finalizeMessage, setFinalizeMessage] = useState('')
  const [holidayReason, setHolidayReason] = useState('')
  const [holidayBusy, setHolidayBusy] = useState(false)
  const records = data.attendance.filter((a) => a.date === date)
  const holiday = (data.holidays || []).find((item) => item.date === date && !item.groupId)
  const canSetHoliday = ['owner', 'reception'].includes(user?.role)

  const toggleHoliday = async () => {
    setHolidayBusy(true)
    setFinalizeMessage('')
    try {
      if (holiday) await deleteHoliday(holiday.id)
      else await saveHoliday({ date, reason: holidayReason || t('admin.attendance.holidayOn') })
    } catch (error) {
      setFinalizeMessage(error.message)
    } finally {
      setHolidayBusy(false)
    }
  }

  const finalize = async () => {
    setFinalizing(true)
    setFinalizeMessage('')
    try {
      const result = await faceApi.finalize(date)
      setFinalizeMessage(faceLabels.finalizeDone({ closed: result?.closed || 0, absent: result?.absent || 0 }))
      await refresh()
    } catch (finalizeError) {
      setFinalizeMessage(finalizeError.message)
    } finally {
      setFinalizing(false)
    }
  }

  return (
    <>
      <PageHeader title={t('admin.attendance.title')} />
      <p className="page-toolbar-note">{tr('Har bir kun uchun umumiy ro‘yxat. Bitta o‘quvchi tarixi — O‘quvchilar bo‘limida kartada.')}</p>
      <div className="page-toolbar">
        <div className="field page-toolbar-field">
          <label htmlFor="attendance-date">{t('common.date')}</label>
          <input id="attendance-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value || todayISO())} />
        </div>
        {FACE_ID_ENABLED && (
          <button type="button" className="btn btn-outline page-toolbar-btn" onClick={finalize} disabled={finalizing}>
            {faceLabels.finalize()}
          </button>
        )}
        {canSetHoliday && (
          <>
            <div className="field page-toolbar-field">
              <label htmlFor="holiday-reason">{t('admin.attendance.holidayReason')}</label>
              <input id="holiday-reason" className="input" value={holidayReason} onChange={(event) => setHolidayReason(event.target.value)} placeholder={t('admin.attendance.holidayOn')} />
            </div>
            <button type="button" className="btn btn-outline page-toolbar-btn" onClick={toggleHoliday} disabled={holidayBusy}>
              {holiday || isHoliday(date, '', data.holidays || []) ? t('admin.attendance.holidayOff') : t('admin.attendance.holiday')}
            </button>
          </>
        )}
        {finalizeMessage ? <span className="page-toolbar-note" aria-live="polite">{finalizeMessage}</span> : null}
      </div>
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('admin.label.student')}</th>
                <th>{t('admin.label.group')}</th>
                <th>{t('common.status')}</th>
                <th>{t('admin.attendance.note')}</th>
                <th>{t('admin.attendance.markedAt')}</th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 ? (
                <tr><td colSpan={5} className="empty-state">{t('admin.attendance.empty')}</td></tr>
              ) : (
                records.map((record) => {
                  const student = data.students.find((s) => s.id === record.studentId)
                  const group = data.groups.find((g) => g.id === record.groupId)
                  const tone = record.status === 'present' ? 'success' : record.status === 'late' ? 'warning' : record.status === 'excused' ? 'info' : 'danger'
                  return (
                    <tr key={record.id}>
                      <td>{student?.name ?? '—'}</td>
                      <td>{group?.name ?? '—'}</td>
                      <td>
                        <Badge tone={tone}>{STATUS_KEYS[record.status] ? t(STATUS_KEYS[record.status]) : record.status}</Badge>
                        {FACE_ID_ENABLED ? <>{' '}<AttendanceSourceTag record={record} labels={faceLabels} showTime={false} /></> : null}
                      </td>
                      <td>{humanizeAttendanceNote(record.note) || '—'}</td>
                      <td>{formatDateTime(attendanceArrivedAt(record))}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
