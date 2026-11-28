import { Card, EmptyState } from '../ui.jsx'
import { displayIsoDate, isoWeekday, tashkentToday, weekdayLong } from '../format.js'
import { t } from '../i18n.js'

function lessonStatusText(lesson) {
  if (lesson.status === 'cancelled') return t('Bekor qilindi')
  if (lesson.status === 'rescheduled') return `${t('Ko‘chirildi')} → ${displayIsoDate(lesson.newDate)}`
  if (lesson.status === 'changed') return t('O‘zgartirilgan')
  return ''
}

function lessonKey(lesson) {
  return `${lesson.groupId}-${isoWeekday(lesson.date)}-${lesson.startTime || ''}-${lesson.endTime || ''}`
}

function weeklyPattern(entries) {
  const unique = new Map()
  for (const lesson of entries) {
    if (['cancelled', 'rescheduled'].includes(lesson.status)) continue
    const key = lessonKey(lesson)
    if (!unique.has(key)) {
      unique.set(key, {
        ...lesson,
        weekday: isoWeekday(lesson.date),
      })
    }
  }
  return [...unique.values()].sort((left, right) => (
    left.weekday - right.weekday
    || String(left.startTime || '').localeCompare(String(right.startTime || ''))
    || String(left.groupName || '').localeCompare(String(right.groupName || ''))
  ))
}

function LessonRow({ lesson, teachers, showTeacher, onChangeGroup, muted = false }) {
  const teacherNames = new Map(teachers.map((teacher) => [teacher.id, teacher.name]))
  const status = lessonStatusText(lesson)
  const off = ['cancelled', 'rescheduled'].includes(lesson.status)
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-t border-[var(--mini-border)] py-2 first:border-t-0">
      <div className="min-w-0">
        <p className={`text-sm font-semibold${off || muted ? ' line-through opacity-60' : ''}`}>
          {lesson.startTime || '—'}{lesson.endTime ? `–${lesson.endTime}` : ''} · {lesson.groupName}
        </p>
        {(status || (showTeacher && lesson.teacherId)) && (
          <p className="text-xs text-[var(--mini-muted)]">
            {[showTeacher ? teacherNames.get(lesson.teacherId) : '', status].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {onChangeGroup && !off && (
        <button type="button" className="mini-link inline-flex min-h-11 min-w-11 shrink-0 items-center text-xs" onClick={() => onChangeGroup(lesson.groupId)}>{t('O‘zgartirish')}</button>
      )}
    </div>
  )
}

/** 7 kunlik jadval: avval takrorlanadigan hafta, keyin shu haftadagi sanalar. */
export default function WeekScheduleScreen({
  entries,
  teachers = [],
  showTeacher = false,
  onChangeGroup,
  today = tashkentToday(),
  className = 'mt-7',
}) {
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(`${today}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() + offset)
    return date.toISOString().slice(0, 10)
  })
  const byDay = new Map(days.map((day) => [day, []]))
  for (const lesson of entries) byDay.get(lesson.date)?.push(lesson)
  for (const list of byDay.values()) list.sort((left, right) => String(left.startTime || '').localeCompare(String(right.startTime || '')))
  const pattern = weeklyPattern(entries)
  const hasAny = pattern.length || [...byDay.values()].some((list) => list.length)

  if (!hasAny) return <section className={className}><EmptyState title={t('Jadval bo‘sh')} /></section>

  return (
    <section className={`${className} grid gap-3`.trim()}>
      {pattern.length > 0 && (
        <Card>
          <h2 className="font-bold">{t('Har hafta')}</h2>
          <p className="mt-1 text-xs text-[var(--mini-muted)]">{t('Guruhning oddiy dars kunlari')}</p>
          <div className="mt-2">
            {pattern.map((lesson) => (
              <div key={lessonKey(lesson)} className="flex items-baseline justify-between gap-3 border-t border-[var(--mini-border)] py-2 first:border-t-0">
                <p className="min-w-[6.5rem] text-sm font-bold">{weekdayLong(lesson.weekday)}</p>
                <p className="min-w-0 flex-1 text-right text-sm">
                  {lesson.startTime || '—'}{lesson.endTime ? `–${lesson.endTime}` : ''}
                  <span className="mt-0.5 block text-xs font-normal text-[var(--mini-muted)]">{lesson.groupName}</span>
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}
      <h2 className="px-1 text-sm font-bold text-[var(--mini-muted)]">{t('Yaqin 7 kun')}</h2>
      {days.map((day) => {
        const lessons = byDay.get(day) || []
        return (
          <Card key={day}>
            <h2 className="font-bold">
              {day === today ? t('Bugun') : weekdayLong(isoWeekday(day))}
              <span className="ml-2 text-xs font-normal text-[var(--mini-muted)]">{displayIsoDate(day)}</span>
            </h2>
            <div className="mt-2">
              {lessons.length
                ? lessons.map((lesson) => (
                  <LessonRow
                    key={`${lesson.groupId}-${lesson.slotId}-${lesson.date}`}
                    lesson={lesson}
                    teachers={teachers}
                    showTeacher={showTeacher}
                    onChangeGroup={onChangeGroup}
                  />
                ))
                : <p className="py-1 text-sm text-[var(--mini-muted)]">{t('Dars yo‘q')}</p>}
            </div>
          </Card>
        )
      })}
    </section>
  )
}
