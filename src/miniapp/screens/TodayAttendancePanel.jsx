import { Card } from '../ui.jsx'
import { displayIsoDate, tashkentToday } from '../format.js'
import { t } from '../i18n.js'

function statusLabel(status) {
  if (status === 'present') return t('Keldi')
  if (status === 'late') return t('Kechikdi')
  if (status === 'absent') return t('Kelmadi')
  return t('Davomat belgilanmagan')
}

function statusClass(status) {
  if (status === 'present') return 'text-emerald-400'
  if (status === 'late') return 'text-amber-400'
  if (status === 'absent') return 'text-rose-400'
  return 'text-[var(--mini-muted)]'
}

export default function TodayAttendancePanel({
  today = tashkentToday(),
  lessons = [],
  attendance = [],
  students = [],
  studentView = false,
}) {
  const day = String(today).slice(0, 10)
  const todayRows = attendance.filter((row) => String(row.date).slice(0, 10) === day)
  const byGroup = new Map(todayRows.map((row) => [row.group_id, row]))

  const uniqueLessons = [...new Map(
    lessons.map((lesson) => [lesson.groupId, lesson]),
  ).values()]

  if (!uniqueLessons.length) {
    return (
      <Card>
        <p className="text-sm text-[var(--mini-muted)]">{displayIsoDate(day)}</p>
        <h2 className="mt-1 font-bold">{t('Bugun davomat')}</h2>
        <p className="mt-2 text-sm text-[var(--mini-muted)]">{t('Bugun dars yo‘q')}</p>
      </Card>
    )
  }

  return (
    <Card>
      <p className="text-sm text-[var(--mini-muted)]">{displayIsoDate(day)}</p>
      <h2 className="mt-1 font-bold">{t('Bugun davomat')}</h2>
      <div className="mt-3 grid gap-2" role="list">
        {uniqueLessons.map((lesson) => {
          const record = byGroup.get(lesson.groupId)
          const timeLabel = lesson.startTime
            ? `${lesson.startTime}${lesson.endTime ? `–${lesson.endTime}` : ''}`
            : ''

          if (studentView) {
            const status = record?.status || null
            return (
              <div key={lesson.groupId} className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--mini-bg)] px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{lesson.groupName}</p>
                  {timeLabel && <p className="text-xs text-[var(--mini-muted)]">{timeLabel}</p>}
                </div>
                <span className={`shrink-0 text-xs font-bold ${statusClass(status)}`}>
                  {statusLabel(status)}
                </span>
              </div>
            )
          }

          const memberIds = students
            .filter((person) => (person.group_ids || []).includes(lesson.groupId))
            .map((person) => person.id)
          const groupRows = todayRows.filter((row) => row.group_id === lesson.groupId)
          const marked = new Set(groupRows.map((row) => row.student_id))
          const present = groupRows.filter((row) => row.status === 'present').length
          const late = groupRows.filter((row) => row.status === 'late').length
          const absent = groupRows.filter((row) => row.status === 'absent').length
          const unmarked = memberIds.filter((id) => !marked.has(id)).length

          return (
            <div key={lesson.groupId} className="rounded-2xl bg-[var(--mini-bg)] px-3 py-2.5">
              <p className="truncate text-sm font-semibold">{lesson.groupName}{timeLabel ? ` · ${timeLabel}` : ''}</p>
              <p className="mt-1 text-xs text-[var(--mini-muted)]">
                {t('Keldi')}: <strong className="text-emerald-400">{present}</strong>
                {' · '}
                {t('Kechikdi')}: <strong className="text-amber-400">{late}</strong>
                {' · '}
                {t('Kelmadi')}: <strong className="text-rose-400">{absent}</strong>
                {unmarked > 0 && (
                  <>
                    {' · '}
                    {t('Belgilanmagan')}: <strong>{unmarked}</strong>
                  </>
                )}
              </p>
            </div>
          )
        })}
      </div>
    </Card>
  )
}