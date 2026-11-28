import { BookOpen, CalendarDays, ClipboardCheck, Users } from 'lucide-react'
import { AttendanceBarChart, GroupStudentsChart } from '../../lib/lazyCharts'
import { PageEnter } from '../../components/motion/PageMotion'
import { Widget, WidgetBoard } from '../../components/home/WidgetBoard'
import { TeacherGroupsPanel } from '../../components/teacher/TeacherGroupsPanel'
import { StatCard, EmptyState } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useLanguage } from '../../context/LanguageContext'
import { getWeeklyAttendance } from '../../lib/analytics'
import { groupsForTeacher, teacherSlotsInGroup } from '../../lib/store'
import { todayISO } from '../../lib/utils'

export default function TeacherDashboard() {
  const { user } = useAuth()
  const { data } = useData()
  const { t } = useLanguage()
  const today = todayISO()
  const groups = groupsForTeacher(data.groups, user.teacherId)
  const studentsCount = groups.reduce((sum, g) => sum + (g.studentIds?.length || 0), 0)
  const todayLessons = groups.reduce(
    (sum, g) => sum + teacherSlotsInGroup(g, user.teacherId).length,
    0,
  )
  const markedToday = data.attendance.filter(
    (a) => a.date === today && groups.some((g) => g.id === a.groupId),
  ).length
  const myGroupsChart = groups.map((g) => ({
    name: g.name.length > 18 ? `${g.name.slice(0, 16)}…` : g.name,
    students: g.studentIds?.length || 0,
  }))
  const groupIds = groups.map((g) => g.id)
  const weeklyAttendance = getWeeklyAttendance(data, groupIds)
  const needsLink = Boolean(user?.id) && !user?.teacherId

  const defaults = [
    { id: 'marked', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
    { id: 'groups', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
    { id: 'students', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
    { id: 'lessons', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
    { id: 'panel', w: 4, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
    { id: 'groupChart', w: 2, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
    { id: 'weekChart', w: 2, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
  ]

  return (
    <PageEnter>
      <div className="teacher-home">
        <WidgetBoard boardId="teacher-home" defaults={defaults}>
          <Widget id="marked">
            <StatCard label={t('teacher.dashboard.markedToday')} value={markedToday} icon={ClipboardCheck} tone="success" featured />
          </Widget>
          <Widget id="groups">
            <StatCard label={t('nav.myGroups')} value={groups.length} icon={BookOpen} tone="info" />
          </Widget>
          <Widget id="students">
            <StatCard label={t('nav.students')} value={studentsCount} icon={Users} tone="default" />
          </Widget>
          <Widget id="lessons">
            <StatCard label={t('teacher.dashboard.lessonTimes')} value={todayLessons} icon={CalendarDays} tone="warning" />
          </Widget>
          <Widget id="panel">
            <section className="teacher-section">
              <div className="teacher-section-head">
                <h3>{t('nav.myGroups')}</h3>
                <p>{t('teacher.groups.sectionHint')}</p>
              </div>
              {needsLink ? (
                <EmptyState
                  title={t('teacher.groups.notLinked')}
                  description={t('teacher.groups.notLinkedHint')}
                />
              ) : (
                <TeacherGroupsPanel
                  groups={groups}
                  teacherId={user.teacherId}
                  attendance={data.attendance}
                  today={today}
                  compact
                />
              )}
            </section>
          </Widget>
          <Widget id="groupChart">
            {myGroupsChart.length > 0 ? <GroupStudentsChart data={myGroupsChart} /> : <EmptyState title={t('nav.myGroups')} />}
          </Widget>
          <Widget id="weekChart">
            <AttendanceBarChart data={weeklyAttendance} />
          </Widget>
        </WidgetBoard>
      </div>
    </PageEnter>
  )
}
