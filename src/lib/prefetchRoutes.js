const loaders = {
  dashboard: () => import('../pages/owner/Dashboard.jsx'),
  groups: () => import('../pages/admin/Groups.jsx'),
  teachers: () => import('../pages/admin/Teachers.jsx'),
  students: () => import('../pages/admin/Students.jsx'),
  schedule: () => import('../pages/owner/Schedule.jsx'),
  attendance: () => import('../pages/admin/Attendance.jsx'),
  finance: () => import('../pages/owner/Finance.jsx'),
  paid: () => import('../pages/owner/Paid.jsx'),
  debtors: () => import('../pages/owner/Debtors.jsx'),
  notifications: () => import('../pages/owner/Notifications.jsx'),
  questions: () => import('../pages/Questions.jsx'),
  appearance: () => import('../pages/settings/Appearance.jsx'),
  account: () => import('../pages/owner/AccountSettings.jsx'),
  staff: () => import('../pages/owner/Users.jsx'),
  absent: () => import('../pages/owner/TodayAbsent.jsx'),
  teacherHome: () => import('../pages/teacher/Dashboard.jsx'),
  teacherGroups: () => import('../pages/teacher/Groups.jsx'),
  teacherAttendance: () => import('../pages/teacher/Attendance.jsx'),
  teacherSchedule: () => import('../pages/teacher/Schedule.jsx'),
  charts: () => import('../components/charts/DashboardCharts.jsx'),
}

const queued = new Set()

function run(key) {
  const load = loaders[key]
  if (!load || queued.has(key)) return
  queued.add(key)
  load().catch(() => queued.delete(key))
}

export function prefetchPath(to) {
  if (!to) return
  const path = String(to).split('?')[0]
  if (/\/(finance|paid|debtors)$/.test(path) || path.endsWith('/finance')) run('charts')
  if (path === '/owner' || path === '/reception' || /\/owner\/?$/.test(path)) {
    run('dashboard')
    run('charts')
    return
  }
  if (path.includes('/groups')) run('groups')
  if (path.includes('/teachers')) run('teachers')
  if (path.includes('/students')) run('students')
  if (path.includes('/schedule')) run(path.includes('/teacher') ? 'teacherSchedule' : 'schedule')
  if (path.includes('/attendance/absent')) run('absent')
  else if (path.includes('/attendance')) run(path.includes('/teacher') ? 'teacherAttendance' : 'attendance')
  if (path.includes('/finance/paid')) run('paid')
  else if (path.includes('/debtors') || path.includes('/payments')) run('debtors')
  else if (path.includes('/finance')) run('finance')
  if (path.includes('/notifications')) run('notifications')
  if (path.includes('/questions')) run('questions')
  if (path.includes('/settings/fon') || path.includes('/appearance')) run('appearance')
  if (path.includes('/settings/account')) run('account')
  if (path.includes('/settings/staff')) run('staff')
  if (path.startsWith('/teacher') && (path === '/teacher' || path === '/teacher/')) {
    run('teacherHome')
    run('charts')
  }
  if (path.includes('/teacher/groups')) run('teacherGroups')
}

export function prefetchStaffWorkspace() {
  ;['dashboard', 'groups', 'students', 'finance', 'charts', 'attendance', 'schedule'].forEach(run)
}