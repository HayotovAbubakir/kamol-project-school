import { canAccessPage, canAccessTable } from '../../shared/role-permissions.js'

/** Mini App sahifasiga rol bo‘yicha ruxsat. */
export function canOpenMiniPage(role, page) {
  if (!role) return false
  const shared = new Set(['dashboard', 'homework', 'detail', 'profile', 'settings', 'notifications'])
  if (shared.has(page)) return true
  if (page === 'attendance') return true
  if (page === 'questions') return canAccessPage(role, 'questions') || role === 'student'
  if (page === 'payments') return role === 'student' || canAccessTable(role, 'payments')
  if (page === 'studentPayments') return role === 'student' || canAccessTable(role, 'payments')
  if (page === 'groups') return role === 'teacher' || (canAccessPage(role, 'groups') && canAccessPage(role, 'students'))
  if (page === 'management') return canAccessPage(role, 'students')
  if (page === 'staff') return role === 'owner'
  if (page === 'finance') return canAccessPage(role, 'finance')
  if (page === 'reports') return ['owner', 'reception', 'teacher'].includes(role)
  if (page === 'debtors' || page === 'absent') return canAccessTable(role, 'payments') || ['owner', 'reception'].includes(role)
  if (page === 'schedule') return role !== 'student' && canAccessPage(role, 'schedule')
  return false
}

/** Yangi rol yoki akkauntga o‘tganda eski (owner/qabulxona) ma’lumotlari qolib ketmasin. */
export function emptyStateForRole(role) {
  if (role === 'student') {
    return {
      groups: [],
      students: [],
      teachers: [],
      absentRows: [],
      reports: [],
      expenses: [],
      salaryPayments: [],
      staffRows: [],
      financeSummary: null,
    }
  }
  if (role === 'teacher') {
    return {
      absentRows: [],
      reports: [],
      expenses: [],
      salaryPayments: [],
      staffRows: [],
      financeSummary: null,
    }
  }
  return {}
}