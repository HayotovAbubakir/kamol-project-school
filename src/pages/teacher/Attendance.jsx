import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PageEnter } from '../../components/motion/PageMotion'
import { EmptyState } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useLanguage } from '../../context/LanguageContext'
import {
  formatLessonTime,
  getGroupLessonSlotsOnDate,
  getTashkentDateISO,
  groupHasLessonOnDate,
} from '../../lib/analytics'
import { groupsForTeacher } from '../../lib/store'
import { formatPhone } from '../../lib/utils'
import { useDialog } from '../../context/DialogContext'
import AttendanceSourceTag from '../../components/face/AttendanceSourceTag.jsx'
import { useSiteFaceLabels } from '../../components/face/useSiteFaceLabels.js'
import { isFaceLockedError } from '../../lib/faceApi.js'
import { FACE_ID_ENABLED } from '../../lib/faceFeature.js'
import { addDays, isHoliday } from '../../../shared/leave.js'

export default function TeacherAttendance() {
  const { user } = useAuth()
  const { data, markAttendance, saveLeave, deleteLeave } = useData()
  const { t } = useLanguage()
  const { confirm } = useDialog()
  const faceLabels = useSiteFaceLabels()
  const [manualOpen, setManualOpen] = useState(!FACE_ID_ENABLED)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const groups = useMemo(
    () => groupsForTeacher(data.groups, user.teacherId),
    [data.groups, user.teacherId],
  )
  const date = getTashkentDateISO()
  const [notes, setNotes] = useState({})
  const [savingId, setSavingId] = useState(null)
  const [saveError, setSaveError] = useState('')
  const [leaveFor, setLeaveFor] = useState(null)
  const [leaveForm, setLeaveForm] = useState({ startDate: '', endDate: '', reason: '' })

  const groupId = searchParams.get('group') || groups[0]?.id || ''
  const selectedGroup = data.groups.find((g) => g.id === groupId)
  const hasLessonToday = selectedGroup
    ? groupHasLessonOnDate(selectedGroup, date, user.teacherId)
    : false
  const todaySlots = selectedGroup
    ? getGroupLessonSlotsOnDate(selectedGroup, date, user.teacherId)
    : []
  const todayTimes = todaySlots
    .map((slot) => `${formatLessonTime({ time: slot.startTime, endTime: slot.endTime })}${slot.status === 'changed' ? ' · O‘zgartirilgan' : ''}`)
    .join(', ')
  const cancelledToday = todaySlots.some((slot) => slot.status === 'cancelled')
  const holidayToday = isHoliday(date, groupId, data.holidays || [])

  useEffect(() => {
    if (!groups.length) return
    if (!groupId || !groups.some((g) => g.id === groupId)) {
      setSearchParams({ group: groups[0].id }, { replace: true })
    }
  }, [groups, groupId, setSearchParams])

  const students = useMemo(() => {
    const group = data.groups.find((g) => g.id === groupId)
    if (!group) return []
    return group.studentIds
      .map((id) => data.students.find((s) => s.id === id))
      .filter(Boolean)
  }, [data, groupId])

  const getRecord = (studentId) =>
    data.attendance.find((a) => a.studentId === studentId && a.groupId === groupId && a.date === date)

  const getStatus = (studentId) => getRecord(studentId)?.status

  const save = async (studentId, status, note) => {
    if (!hasLessonToday || savingId) return
    const record = getRecord(studentId)
    const askOverride = () => confirm({
      message: faceLabels.overrideConfirm(),
      confirmLabel: faceLabels.overrideAction(),
      tone: 'danger',
    })
    let overrideFace = false
    if (FACE_ID_ENABLED && record?.source === 'face' && record.checkedInAt) {
      if (!(await askOverride())) return
      overrideFace = true
    }
    setSavingId(studentId)
    setSaveError('')
    try {
      try {
        await markAttendance({ studentId, groupId, status, note, markedBy: user.id, overrideFace })
      } catch (lockError) {
        if (overrideFace || !isFaceLockedError(lockError)) throw lockError
        if (await askOverride()) await markAttendance({ studentId, groupId, status, note, markedBy: user.id, overrideFace: true })
      }
    } catch (err) {
      const name = data.students.find((s) => s.id === studentId)?.name || ''
      setSaveError(`${name ? `${name}: ` : ''}${err.message || t('domain.error.dataLoadFailed')}`)
    } finally {
      setSavingId(null)
    }
  }

  const setStatus = (studentId, status) => save(
    studentId,
    status,
    notes[studentId] ?? getRecord(studentId)?.note ?? '',
  )

  const openLeave = (studentId) => {
    const active = (data.leaves || []).find((leave) => leave.studentId === studentId && leave.groupId === groupId && leave.endDate >= date)
    setLeaveFor(studentId)
    setLeaveForm({
      startDate: active?.startDate || date,
      endDate: active?.endDate || date,
      reason: active?.reason || '',
    })
  }

  const applyPreset = (days) => {
    const startDate = leaveForm.startDate || date
    setLeaveForm((form) => ({ ...form, startDate, endDate: addDays(startDate, days - 1) }))
  }

  const submitLeave = async (studentId) => {
    setSavingId(studentId)
    setSaveError('')
    try {
      await saveLeave({
        studentId,
        groupId,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        reason: leaveForm.reason,
      })
      setLeaveFor(null)
    } catch (err) {
      setSaveError(err.message || t('domain.error.dataLoadFailed'))
    } finally {
      setSavingId(null)
    }
  }

  const removeLeave = async (leaveId, studentId) => {
    setSavingId(studentId)
    setSaveError('')
    try {
      await deleteLeave(leaveId)
      setLeaveFor(null)
    } catch (err) {
      setSaveError(err.message || t('domain.error.dataLoadFailed'))
    } finally {
      setSavingId(null)
    }
  }

  const saveNote = (studentId) => {
    const current = getStatus(studentId)
    if (!current) return
    const nextNote = notes[studentId]
    if (nextNote === undefined || nextNote === (getRecord(studentId)?.note ?? '')) return
    return save(studentId, current, nextNote || '')
  }

  if (!user?.teacherId) {
    return (
      <PageEnter>
        <EmptyState
          title={t('teacher.groups.notLinked')}
          description={t('teacher.groups.notLinkedHint')}
        />
      </PageEnter>
    )
  }

  if (!groups.length) {
    return (
      <PageEnter>
        <EmptyState
          title={t('teacher.groups.empty')}
          description={t('teacher.groups.emptyHint')}
        />
      </PageEnter>
    )
  }

  const markedCount = students.filter((s) => getStatus(s.id)).length

  return (
    <PageEnter>
      <div className="teacher-attendance">
        <div className="attendance-toolbar-card">
          <div className="attendance-toolbar-top">
            <div className="attendance-toolbar-title">
              <strong>{t('teacher.attendance.group')}</strong>
              <span>{date.split('-').reverse().join('.')}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/teacher/groups')}>
              {t('nav.myGroups')}
            </button>
          </div>

          <div className="attendance-group-tabs" role="tablist" aria-label={t('teacher.attendance.group')}>
            {groups.map((group) => {
              const active = group.id === groupId
              const hasLesson = groupHasLessonOnDate(group, date, user.teacherId)
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`attendance-group-tab${active ? ' is-active' : ''}${hasLesson ? '' : ' is-idle'}`}
                  onClick={() => setSearchParams({ group: group.id })}
                >
                  {group.name}
                </button>
              )
            })}
          </div>

          <div className="attendance-toolbar-meta">
            {hasLessonToday ? (
              <>
                <span>{t('teacher.attendance.lessonToday', { times: todayTimes })}</span>
                <strong>{t('teacher.attendance.progress', { marked: markedCount, total: students.length })}</strong>
              </>
            ) : (
              <span className="attendance-toolbar-warning">
                {holidayToday ? t('teacher.attendance.holiday') : cancelledToday ? 'Bugungi dars bekor qilingan.' : t('teacher.attendance.noLessonToday')}
              </span>
            )}
          </div>
        </div>

        {saveError && <div className="alert alert-error" role="alert">{saveError}</div>}

        {FACE_ID_ENABLED && hasLessonToday && students.length > 0 && (
          <div className="attendance-toolbar-card">
            <div className="attendance-toolbar-top">
              <div className="attendance-toolbar-title">
                <strong>{faceLabels.manualTitle()}</strong>
                <span>{faceLabels.manualHint()}</span>
              </div>
              <button type="button" className="btn btn-outline btn-sm" aria-expanded={manualOpen} onClick={() => setManualOpen((value) => !value)}>
                {manualOpen ? faceLabels.hideManual() : faceLabels.showManual()}
              </button>
            </div>
          </div>
        )}

        {!hasLessonToday && !students.length ? (
          <EmptyState
            title={holidayToday ? t('teacher.attendance.holiday') : cancelledToday ? 'Dars bekor qilingan' : t('teacher.attendance.noLessonToday')}
            description={holidayToday ? t('teacher.attendance.holidayHint') : cancelledToday ? 'Davomat belgilash shart emas.' : t('teacher.attendance.noLessonTodayHint')}
          />
        ) : students.length === 0 ? (
          <EmptyState title={t('teacher.attendance.noStudents')} />
        ) : (
          <div className="attendance-grid">
            {students.map((student) => {
              const status = getStatus(student.id)
              const noteValue = notes[student.id]
                ?? getRecord(student.id)?.note
                ?? ''
              return (
                <div key={student.id} className={`attendance-row${savingId === student.id ? ' is-saving' : ''}`}>
                  <div className="attendance-student">
                    <strong>{student.name}</strong>
                    <div className="attendance-phone">
                      {student.phone ? formatPhone(student.phone) : '—'}
                    </div>
                    {FACE_ID_ENABLED && getRecord(student.id) ? <AttendanceSourceTag record={getRecord(student.id)} labels={faceLabels} /> : null}
                    {manualOpen && (
                      <input
                        className="input attendance-note-input"
                        aria-label={`${student.name} — ${t('teacher.attendance.notePlaceholder')}`}
                        placeholder={t('teacher.attendance.notePlaceholder')}
                        value={noteValue}
                        onChange={(e) => setNotes({ ...notes, [student.id]: e.target.value })}
                        onBlur={() => saveNote(student.id)}
                      />
                    )}
                  </div>
                  {(() => {
                    const activeLeave = (data.leaves || []).find((leave) => leave.studentId === student.id && leave.groupId === groupId && leave.endDate >= date && leave.startDate <= leave.endDate)
                    return (
                      <div className="leave-panel">
                        {activeLeave ? <span className="status-btn active-excused">{t('teacher.attendance.excusedRange', { start: activeLeave.startDate, end: activeLeave.endDate })}</span> : null}
                        <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(savingId)} onClick={() => openLeave(student.id)}>
                          {t('teacher.attendance.excused')}
                        </button>
                        {leaveFor === student.id && (
                          <div className="leave-panel-row">
                            <label className="field"><span>{t('teacher.attendance.from')}</span>
                              <input type="date" className="input" value={leaveForm.startDate} onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })} />
                            </label>
                            <label className="field"><span>{t('teacher.attendance.to')}</span>
                              <input type="date" className="input" value={leaveForm.endDate} onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })} />
                            </label>
                            <label className="field"><span>{t('teacher.attendance.reason')}</span>
                              <input className="input" value={leaveForm.reason} placeholder={t('teacher.attendance.reasonPlaceholder')} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} />
                            </label>
                            {[1, 5, 7, 30, 60].map((days) => (
                              <button key={days} type="button" className="btn btn-ghost btn-sm" onClick={() => applyPreset(days)}>{t(`teacher.attendance.preset.${days}`)}</button>
                            ))}
                            <button type="button" className="btn btn-sm" disabled={Boolean(savingId)} onClick={() => submitLeave(student.id)}>{t('common.save')}</button>
                            {activeLeave ? <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(savingId)} onClick={() => removeLeave(activeLeave.id, student.id)}>{t('common.delete')}</button> : null}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                  {!hasLessonToday || holidayToday ? null : !manualOpen ? (
                    <div className="attendance-actions">
                      <span className={`status-btn${status ? ` active-${status}` : ''}`}>
                        {status ? t(`teacher.attendance.${status}`) : '—'}
                      </span>
                    </div>
                  ) : <div className="attendance-actions">
                    <button
                      type="button"
                      disabled={Boolean(savingId)}
                      aria-pressed={status === 'present'}
                      className={`status-btn${status === 'present' ? ' active-present' : ''}`}
                      onClick={() => setStatus(student.id, 'present')}
                    >
                      {t('teacher.attendance.present')}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(savingId)}
                      aria-pressed={status === 'late'}
                      className={`status-btn${status === 'late' ? ' active-late' : ''}`}
                      onClick={() => setStatus(student.id, 'late')}
                    >
                      {t('teacher.attendance.late')}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(savingId)}
                      aria-pressed={status === 'absent'}
                      className={`status-btn${status === 'absent' ? ' active-absent' : ''}`}
                      onClick={() => setStatus(student.id, 'absent')}
                    >
                      {t('teacher.attendance.absent')}
                    </button>
                  </div>}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </PageEnter>
  )
}
