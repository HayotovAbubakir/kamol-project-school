import { authJson, batchSelect, cloudflare, usernameToEmail, usernameToEmailCandidates, normalizeUsername, MIN_PASSWORD_LENGTH } from './cloudflare'
import { currentMonthYear, todayISO, toStoredExpenseCategory } from './utils'
import { primaryGroupTeacherId, studentMonthlyFee, validateGroupSchedule } from './store'
import { translate } from '../i18n/runtime'
import { normalizePhone, packParentPhones, parseParentPhones } from './phone'
import { loginBaseFromName } from '../../shared/account-credentials.js'
import { normalizeScheduleWeekdays } from '../../shared/schedule.js'
import { groupFeeHistoryByGroup, parseNullableFee } from '../../shared/fees.js'

function requireClient() {
  if (!cloudflare) throw new Error('Cloudflare Worker API is unavailable.')
  return cloudflare
}

// Token mahalliy sessiyadan olinadi; 401 bo‘lsa authFetch bir marta yangilaydi (alohida /auth/me so‘rovi kerak emas).
async function workerApiRequest(path, body = undefined) {
  const result = await authJson(path, {
    method: body === undefined ? 'GET' : 'POST',
    body,
    fallbackError: 'So‘rovni bajarib bo‘lmadi.',
  })
  return result.data
}

function throwDbError(error, fallbackKey = 'domain.error.dataLoadFailed') {
  if (!error) throw new Error(translate(fallbackKey))
  const msg = [error.message, error.details, error.hint].filter(Boolean).join(' — ')
  throw new Error(msg || translate(fallbackKey))
}

function asUuidOrNull(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
    ? raw
    : null
}

function clockMinutes(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/)
  if (!match) return ''
  const hours = Number(match[1])
  if (hours > 23) return ''
  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

function resolveSlotTeacherId(slot, fallbackTeacherId) {
  const fallback = asUuidOrNull(fallbackTeacherId)
  if (slot != null && (Object.hasOwn(slot, 'teacherId') || Object.hasOwn(slot, 'teacher_id'))) {
    return asUuidOrNull(slot.teacherId ?? slot.teacher_id)
  }
  return fallback
}

function normalizeSchedulePayload(schedule = [], fallbackTeacherId = null) {
  return normalizeScheduleWeekdays(schedule).map((slot, index) => ({
    slotId: String(slot.slotId || slot.slot_id || `slot-${index}`),
    day: Number(slot.day),
    startTime: clockMinutes(slot.startTime),
    endTime: clockMinutes(slot.endTime),
    teacherId: resolveSlotTeacherId(slot, fallbackTeacherId),
  }))
}

function normalizeIncomingSchedule(schedule = [], fallbackTeacherId = null) {
  return normalizeSchedulePayload(schedule, fallbackTeacherId)
}

/** Kun/vaqt o‘zgarganini (ustozsiz) solishtirish. */
export function timetableSignature(schedule) {
  return JSON.stringify(normalizeSchedulePayload(schedule).map((slot) => ({
    day: Number(slot.day) || 0,
    startTime: slot.startTime,
    endTime: slot.endTime,
  })))
}

/** Jadval haqiqatan o‘zgarganini solishtirish. `15:00` va `15:00:00` bir xil. */
export function scheduleChangeSignature(schedule, teacherId) {
  return JSON.stringify(normalizeSchedulePayload(schedule, teacherId).map((slot) => ({
    day: Number(slot.day) || 0,
    startTime: slot.startTime,
    endTime: slot.endTime,
    teacherId: slot.teacherId || null,
  })))
}

function parentPhoneForDb(payload) {
  if (payload.fatherPhone != null || payload.motherPhone != null) {
    return packParentPhones(payload.fatherPhone, payload.motherPhone)
  }
  if (payload.parentPhone != null) {
    const { fatherPhone, motherPhone } = parseParentPhones(payload.parentPhone)
    return packParentPhones(fatherPhone, motherPhone)
  }
  return undefined
}

function mapTeacher(row) {
  return {
    id: row.id,
    name: row.name,
    patronymic: row.patronymic || '',
    phone: row.phone || '',
    subject: row.subject || '',
    monthlySalary: Number(row.monthly_salary) || 0,
  }
}

function mapGroup(row, studentIds = []) {
  const schedule = normalizeIncomingSchedule(
    Array.isArray(row.schedule) ? row.schedule : [],
    row.teacher_id,
  )
  return {
    id: row.id,
    name: row.name,
    teacherId: row.teacher_id || primaryGroupTeacherId({ schedule, teacherId: row.teacher_id }),
    roomId: null,
    monthlyFee: Number(row.monthly_fee) || 0,
    schedule,
    studentIds,
  }
}

function tashkentTodayValue() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function mapStudent(row, groupIds = [], groupFees = {}) {
  return {
    id: row.id,
    name: row.name,
    patronymic: row.patronymic || '',
    phone: row.phone || '',
    parentPhone: row.parent_phone || '',
    publicCode: row.public_code || '',
    username: row.login || row.username || '',
    telegramLinked: Boolean(row.telegram_id),
    monthlyFee: 0,
    joinedAt: row.joined_at,
    groupIds,
    groupFees,
  }
}

function mapPayment(row) {
  return {
    id: row.id,
    studentId: row.student_id || null,
    studentName: row.student_name || '',
    amount: Number(row.amount) || 0,
    month: row.month,
    year: row.year,
    paidAt: row.paid_at,
    method: row.method || 'cash',
    note: row.note || '',
    voidedAt: row.voided_at || null,
    voidedBy: row.voided_by || null,
    voidReason: row.void_reason || '',
    updatedAt: row.updated_at || null,
  }
}

function mapSalary(row) {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    amount: Number(row.amount) || 0,
    paidAt: row.paid_at,
  }
}

function mapExpense(row) {
  return {
    id: row.id,
    title: row.title,
    amount: Number(row.amount) || 0,
    category: row.category,
    date: row.date,
    recordedBy: row.recorded_by,
  }
}

function mapAttendance(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    groupId: row.group_id,
    date: row.date,
    status: row.status,
    note: row.note || '',
    markedBy: row.marked_by,
    markedAt: row.marked_at,
    source: row.source || 'manual',
    checkedInAt: row.checked_in_at || null,
    lateMinutes: row.late_minutes ?? null,
    checkedOutAt: row.checked_out_at || null,
  }
}

function mapLeave(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    groupId: row.group_id,
    startDate: row.start_date,
    endDate: row.end_date,
    reason: row.reason || '',
    createdBy: row.created_by || null,
  }
}

function mapHoliday(row) {
  return {
    id: row.id,
    date: row.date,
    groupId: row.group_id || '',
    reason: row.reason || '',
  }
}

function mapCampusVisit(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    date: row.date,
    checkedInAt: row.checked_in_at || null,
    checkedOutAt: row.checked_out_at || null,
    source: row.source || 'hr',
    createdAt: row.created_at || null,
  }
}

function mapProfile(row) {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    role: row.role,
    teacherId: row.teacher_id,
    studentId: row.student_id,
    telegramId: row.telegram_id,
    isActive: row.is_active !== false && row.is_active !== 0,
  }
}

/** DataContext bo‘limlari; `groups` va `students` bir-biriga bog‘liq, shuning uchun birga yuklanadi. */
export const DATA_SCOPES = Object.freeze(['users', 'teachers', 'groups', 'students', 'payments', 'salaryPayments', 'expenses', 'attendance', 'campusVisits'])

function scopeQueries(db, role, scopes) {
  const isOwner = role === 'owner'
  const isStaff = isOwner || role === 'reception'
  const queries = {}
  if (isOwner && scopes.has('users')) queries.profiles = db.from('profiles').select('*').order('created_at')
  if (scopes.has('teachers')) queries.teachers = db.from('teachers').select('*').order('created_at')
  if (scopes.has('groups') || scopes.has('students')) {
    queries.groups = db.from('groups').select('*').order('created_at')
    queries.students = db.from('students').select('*').order('created_at')
    queries.links = db.from('group_students').select('*').order('group_id')
    if (isStaff) queries.feeHistory = db.from('group_fee_history').select('group_id, monthly_fee, valid_from').order('group_id')
  }
  if (isStaff && scopes.has('payments')) queries.payments = db.from('payments').select('*').order('paid_at')
  if (isOwner && scopes.has('salaryPayments')) queries.salary = db.from('salary_payments').select('*').order('paid_at')
  if (isOwner && scopes.has('expenses')) queries.expenses = db.from('expenses').select('*').order('date', { ascending: false })
  if (scopes.has('attendance')) {
    queries.attendance = db.from('attendance').select('*').order('date', { ascending: false })
    if (role !== 'student') {
      queries.leaves = db.from('student_leaves').select('*').order('start_date', { ascending: false })
      queries.holidays = db.from('school_holidays').select('*').order('date', { ascending: false })
    }
  }
  if (isStaff && scopes.has('campusVisits')) queries.campusVisits = db.from('campus_visits').select('*').order('date', { ascending: false })
  return queries
}

/**
 * Barcha kerakli jadvallar + jadval holati bitta `/api/bootstrap` so‘rovida.
 * Eski Worker (404) bilan ishlaganda avvalgidek parallel `/api/db` so‘rovlariga qaytadi.
 */
async function fetchQueries(queries, withSchedule) {
  const keys = Object.keys(queries)
  const batch = await batchSelect(queries, { schedule: withSchedule })
  if (batch) return batch
  const [rows, schedule] = await Promise.all([
    Promise.all(keys.map((key) => queries[key].all())),
    withSchedule ? workerApiRequest('/api/schedule/state') : null,
  ])
  return { results: Object.fromEntries(keys.map((key, index) => [key, rows[index]])), schedule }
}

function buildGroupsAndStudents(results, scheduleState) {
  // Narx tarixi ixtiyoriy: migratsiya hali qo‘llanmagan bazada joriy narx ishlatiladi.
  const feeHistoryRes = results.feeHistory || { data: [], error: null }
  const feeHistoryByGroup = groupFeeHistoryByGroup(feeHistoryRes.error ? [] : feeHistoryRes.data || [])
  const studentIdsByGroup = {}
  const groupIdsByStudent = {}
  const groupFeesByStudent = {}
  for (const link of results.links.data || []) {
    if (!studentIdsByGroup[link.group_id]) studentIdsByGroup[link.group_id] = []
    studentIdsByGroup[link.group_id].push(link.student_id)
    if (!groupIdsByStudent[link.student_id]) groupIdsByStudent[link.student_id] = []
    groupIdsByStudent[link.student_id].push(link.group_id)
    const override = parseNullableFee(link.monthly_fee)
    if (override != null) {
      if (!groupFeesByStudent[link.student_id]) groupFeesByStudent[link.student_id] = {}
      groupFeesByStudent[link.student_id][link.group_id] = override
    }
  }
  const scheduleByGroup = new Map((scheduleState?.groups || []).map((state) => [state.group_id, state]))
  const today = tashkentTodayValue()
  const groups = (results.groups.data || []).map((g) => {
    const state = scheduleByGroup.get(g.id)
    const activeVersion = (state?.versions || [])
      .filter((version) => version.valid_from <= today && (!version.valid_to || today < version.valid_to))
      // shared/schedule.js getEffectiveLesson bilan bir xil tartib: valid_from, created_at, id.
      .sort((left, right) => String(left.valid_from).localeCompare(String(right.valid_from))
        || String(left.created_at || '').localeCompare(String(right.created_at || ''))
        || String(left.id || '').localeCompare(String(right.id || '')))
      .at(-1)
    const schedule = activeVersion?.schedule
      ? (Array.isArray(activeVersion.schedule) ? activeVersion.schedule : JSON.parse(activeVersion.schedule))
      : g.schedule
    return {
      ...mapGroup({ ...g, schedule }, studentIdsByGroup[g.id] || []),
      scheduleVersions: state?.versions || [],
      scheduleOverrides: state?.overrides || [],
      feeHistory: feeHistoryByGroup.get(g.id) || [],
    }
  })
  const students = (results.students.data || []).map((s) => {
    const student = mapStudent(s, groupIdsByStudent[s.id] || [], groupFeesByStudent[s.id] || {})
    student.monthlyFee = studentMonthlyFee(student, groups)
    return student
  })
  return { groups, students }
}

/** Faqat so‘ralgan bo‘limlarni yuklaydi (masalan to‘lovdan keyin faqat `payments`). */
export async function loadTables(role = 'owner', scopeList = DATA_SCOPES) {
  const db = requireClient()
  const scopes = new Set(scopeList)
  const queries = scopeQueries(db, role, scopes)
  const needsGroups = Boolean(queries.groups)
  const { results, schedule } = await fetchQueries(queries, needsGroups)

  const firstError = Object.entries(results).find(([key, result]) => !['feeHistory', 'campusVisits', 'leaves', 'holidays'].includes(key) && result.error)?.[1].error
  if (firstError) {
    const error = new Error(firstError.message || translate('domain.error.dataLoadFailed'))
    if (firstError.status) error.status = firstError.status
    throw error
  }

  const rows = (key) => results[key]?.error ? [] : results[key]?.data || []
  const next = {}
  if (scopes.has('users')) next.users = rows('profiles').map(mapProfile)
  if (scopes.has('teachers')) next.teachers = rows('teachers').map(mapTeacher)
  if (needsGroups) Object.assign(next, buildGroupsAndStudents(results, schedule))
  if (scopes.has('payments')) next.payments = rows('payments').map(mapPayment)
  if (scopes.has('salaryPayments')) next.salaryPayments = rows('salary').map(mapSalary)
  if (scopes.has('expenses')) next.expenses = rows('expenses').map(mapExpense)
  if (scopes.has('attendance')) {
    next.attendance = rows('attendance').map(mapAttendance)
    next.leaves = rows('leaves').map(mapLeave)
    next.holidays = rows('holidays').map(mapHoliday)
  }
  if (scopes.has('campusVisits')) next.campusVisits = rows('campusVisits').map(mapCampusVisit)
  return next
}

export async function loadAll(role = 'owner') {
  return { rooms: [], ...(await loadTables(role, DATA_SCOPES)) }
}

export async function fetchProfile(userId) {
  const { data, error } = await requireClient().auth.getUser()
  if (error) throw error
  if (!data.user || data.user.id !== userId) throw new Error('Foydalanuvchi profili topilmadi.')
  return mapProfile(data.user)
}

export async function addTeacher(payload) {
  const db = requireClient()
  const name = (payload.name || '').trim()
  if (!name) throw new Error(translate('domain.error.teacherNameRequired'))

  const username = (payload.username || '').trim()
  const password = String(payload.password || '')
  const wantsLogin = Boolean(username || password)
  if (wantsLogin && (!username || !password)) {
    throw new Error(translate('domain.error.credentialsRequired'))
  }
  if (wantsLogin && password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(translate('domain.error.passwordTooShort'))
  }

  const salary = payload.monthlySalary == null || payload.monthlySalary === ''
    ? 0
    : Number(payload.monthlySalary)
  if (!Number.isFinite(salary) || salary < 0) throw new Error(translate('domain.error.salaryInvalid'))

  const phone = normalizePhone(payload.phone)
  const patronymic = String(payload.patronymic || '').trim()
  if (patronymic.length < 2) throw new Error(translate('domain.error.patronymicRequired'))
  const { data, error } = await db.from('teachers').insert({
    name,
    patronymic,
    phone,
    subject: String(payload.subject || '').trim(),
    monthly_salary: salary,
  }).select().single()
  if (error) throw error

  const teacher = mapTeacher(data)
  if (wantsLogin) {
    try {
      await createLinkedAccount({
        username,
        password,
        name,
        role: 'teacher',
        teacherId: teacher.id,
      })
    } catch (accountErr) {
      const reason = accountErr?.message || translate('domain.error.userNotCreated')
      return {
        ...teacher,
        loginError: translate('domain.error.teacherCreatedLoginFailed', { reason }),
      }
    }
  }
  return teacher
}

export async function updateTeacher(id, updates) {
  const db = requireClient()

  const username = String(updates.username || '').trim().toLowerCase()
  const password = String(updates.password || '')
  const wantsLogin = Boolean(username || password)

  const { data: linked, error: linkedError } = await db
    .from('profiles')
    .select('id, username')
    .eq('teacher_id', id)
    .eq('role', 'teacher')
    .maybeSingle()
  if (linkedError) throw linkedError

  if (linked && password) {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(translate('domain.error.passwordTooShort'))
    }
  } else if (wantsLogin && !linked && (!username || !password)) {
    throw new Error(translate('domain.error.credentialsRequired'))
  }
  if (wantsLogin && !linked && password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(translate('domain.error.passwordTooShort'))
  }

  const patch = {}
  if (updates.name != null) patch.name = String(updates.name).trim()
  if (updates.patronymic != null) patch.patronymic = String(updates.patronymic).trim()
  if (updates.phone != null) patch.phone = normalizePhone(updates.phone)
  if (updates.subject != null) patch.subject = String(updates.subject).trim()
  if (updates.monthlySalary != null) patch.monthly_salary = Number(updates.monthlySalary)

  if (Object.keys(patch).length) {
    const { error } = await db.from('teachers').update(patch).eq('id', id)
    if (error) throw error
  }

  const name = patch.name
    || (await db.from('teachers').select('name').eq('id', id).single()).data?.name
    || ''

  if (!linked && username && password) {
    await createLinkedAccount({
      username,
      password,
      name,
      role: 'teacher',
      teacherId: id,
    })
    return
  }

  if (linked?.id) {
    const profilePatch = { name }
    if (username && username !== linked.username) {
      profilePatch.username = username
    }
    const { error: profileError } = await db.from('profiles').update(profilePatch).eq('id', linked.id)
    if (profileError) throw profileError

    if (password) {
      const { error: pwError } = await db.rpc('staff_set_user_password', {
        target_user: linked.id,
        new_password: password,
      })
      if (pwError) throw new Error(pwError.message || translate('domain.error.passwordChangeFailed'))
    }
  }
}

export async function deleteTeacher(id) {
  const db = requireClient()
  const { error } = await db.from('teachers').delete().eq('id', id)
  if (error) throw error
}

export async function addGroup(payload, currentGroups = []) {
  const db = requireClient()

  const schedule = normalizeSchedulePayload(payload.schedule, payload.teacherId)
  const draft = {
    name: (payload.name || '').trim(),
    teacherId: primaryGroupTeacherId({ schedule, teacherId: asUuidOrNull(payload.teacherId) }),
    roomId: null,
    monthlyFee: Number(String(payload.monthlyFee ?? '').replace(/\D/g, '')) || 0,
    schedule,
    studentIds: (payload.studentIds || []).map(asUuidOrNull).filter(Boolean),
  }
  if (!draft.name) throw new Error(translate('domain.error.groupNameRequired'))
  if (!Number.isFinite(draft.monthlyFee) || draft.monthlyFee < 0) {
    throw new Error(translate('domain.error.monthlyFeeInvalid'))
  }
  const conflict = validateGroupSchedule(currentGroups, draft)
  if (conflict) throw new Error(conflict)

  const row = {
    name: draft.name,
    teacher_id: draft.teacherId,
    monthly_fee: draft.monthlyFee,
    schedule: draft.schedule,
  }

  let { data, error } = await db.from('groups').insert(row).select().single()

  // Eski DB: monthly_fee ustuni yo'q bo'lsa, usiz qayta urinadi
  if (error && /monthly_fee|PGRST204/i.test(`${error.code || ''} ${error.message} ${error.details || ''} ${error.hint || ''}`)) {
    const withoutFee = { ...row }
    delete withoutFee.monthly_fee
    ;({ data, error } = await db.from('groups').insert(withoutFee).select().single())
  }

  if (error) throwDbError(error, 'domain.error.groupSaveFailed')

  const studentIds = draft.studentIds
  if (studentIds.length) {
    const { error: linkError } = await db.from('group_students').insert(
      studentIds.map((studentId) => ({ group_id: data.id, student_id: studentId })),
    )
    if (linkError) throwDbError(linkError, 'domain.error.groupSaveFailed')
  }

  return mapGroup(data, studentIds)
}

export async function updateGroup(id, updates, currentGroups = []) {
  const db = requireClient()
  const existing = currentGroups.find((g) => g.id === id)
  if (!existing) throw new Error(translate('domain.error.groupNotFound'))

  const nextSchedule = updates.schedule != null
    ? normalizeSchedulePayload(updates.schedule, updates.teacherId ?? existing.teacherId)
    : existing.schedule
  const merged = {
    ...existing,
    ...updates,
    schedule: nextSchedule,
    teacherId: updates.schedule != null
      ? primaryGroupTeacherId({ schedule: nextSchedule, teacherId: asUuidOrNull(updates.teacherId) })
      : (updates.teacherId !== undefined ? asUuidOrNull(updates.teacherId) : existing.teacherId),
    roomId: null,
  }
  if (updates.monthlyFee != null) {
    const fee = Number(String(updates.monthlyFee).replace(/\D/g, '')) || 0
    if (!Number.isFinite(fee) || fee < 0) throw new Error(translate('domain.error.monthlyFeeInvalid'))
    merged.monthlyFee = fee
  }
  // Faqat teacherId o‘zgarsa — barcha slotlarga bir xil o‘qituvchi
  if (updates.teacherId !== undefined && updates.schedule == null) {
    const tid = asUuidOrNull(updates.teacherId)
    merged.schedule = (existing.schedule || []).map((slot) => ({ ...slot, teacherId: tid }))
    merged.teacherId = tid
  }
  const conflict = validateGroupSchedule(currentGroups, merged, id)
  if (conflict) throw new Error(conflict)

  const timetableChanged = updates.schedule != null
    && timetableSignature(existing.schedule) !== timetableSignature(merged.schedule)
  const teachersChanged = (updates.schedule != null || updates.teacherId !== undefined)
    && scheduleChangeSignature(existing.schedule, existing.teacherId)
      !== scheduleChangeSignature(merged.schedule, merged.teacherId)
  const scheduleChanged = timetableChanged || teachersChanged
  if (scheduleChanged) {
    const reason = String(updates.scheduleReason || '').trim()
      || (teachersChanged && !timetableChanged ? 'O‘qituvchi darsiga biriktirildi' : '')
    if (reason.length < 3) throw new Error('Jadval o‘zgarishining sababini kamida 3 ta belgi bilan yozing.')
    await createScheduleChange({
      requestId: crypto.randomUUID(),
      groupId: id,
      type: 'replace',
      validFrom: tashkentTodayValue(),
      schedule: merged.schedule.map((slot, index) => ({
        slotId: String(slot.slotId || `slot-${index}`),
        day: Number(slot.day),
        startTime: clockMinutes(slot.startTime),
        endTime: clockMinutes(slot.endTime),
        teacherId: slot.teacherId || null,
      })),
      reason,
    })
  }

  const patch = {}
  if (updates.name != null) patch.name = updates.name
  if (updates.monthlyFee != null) patch.monthly_fee = merged.monthlyFee

  if (Object.keys(patch).length) {
    const { error } = await db.from('groups').update(patch).eq('id', id)
    if (error && patch.monthly_fee != null && /monthly_fee|PGRST204/i.test(`${error.code || ''} ${error.message}`)) {
      const withoutFee = { ...patch }
      delete withoutFee.monthly_fee
      const { error: retryError } = await db.from('groups').update(withoutFee).eq('id', id)
      if (retryError) throwDbError(retryError, 'domain.error.groupSaveFailed')
    } else if (error) {
      throwDbError(error, 'domain.error.groupSaveFailed')
    }
  }

  if (updates.studentIds) {
    // Faqat farqni yozamiz: xato bo‘lsa ham guruh to‘liq bo‘shab qolmaydi.
    const nextIds = [...new Set(updates.studentIds.map(asUuidOrNull).filter(Boolean))]
    const currentIds = new Set(existing.studentIds || [])
    const removed = [...currentIds].filter((studentId) => !nextIds.includes(studentId))
    const added = nextIds.filter((studentId) => !currentIds.has(studentId))
    if (added.length) {
      const { error: insError } = await db.from('group_students').insert(
        added.map((studentId) => ({ group_id: id, student_id: studentId })),
      )
      if (insError) throwDbError(insError, 'domain.error.groupSaveFailed')
    }
    if (removed.length) {
      const { error: delError } = await db.from('group_students').delete()
        .eq('group_id', id)
        .in('student_id', removed)
      if (delError) throwDbError(delError, 'domain.error.groupSaveFailed')
    }
  }
}

export async function addStudent(payload) {
  const name = (payload.name || '').trim()
  if (!name) throw new Error(translate('domain.error.studentNameRequired'))
  const password = String(payload.password || '')
  if (password.length < 6) throw new Error('O‘quvchi paroli kamida 6 belgidan iborat bo‘lishi kerak.')
  const patronymic = String(payload.patronymic || '').trim()
  if (patronymic.length < 2) throw new Error(translate('domain.error.patronymicRequired'))
  const { data, error } = await requireClient().functions.invoke('students', {
    body: {
      name,
      patronymic,
      phone: normalizePhone(payload.phone),
      parent_phone: parentPhoneForDb(payload) ?? '',
      monthly_fee: 0,
      joined_at: payload.joinedAt || todayISO(),
      group_ids: payload.groupIds || [],
      username: payload.username || loginBaseFromName(name),
      auto_username: Boolean(payload.autoUsername),
      password,
    },
  })
  if (error) throw error
  const student = data?.data
  if (!student) throw new Error('O‘quvchi akkaunti yaratilmadi.')
  return mapStudent({
    id: student.id,
    name: student.name,
    phone: student.phone,
    parent_phone: student.parent_phone,
    public_code: student.public_code,
    login: student.username,
  }, student.group_ids || payload.groupIds || [])
}

export async function updateStudentGroupFee(studentId, groupId, monthlyFee) {
  const db = requireClient()
  const override = monthlyFee == null || monthlyFee === ''
    ? null
    : Number(String(monthlyFee).replace(/\D/g, '')) || 0
  if (override != null && (!Number.isFinite(override) || override < 0)) {
    throw new Error(translate('domain.error.monthlyFeeInvalid'))
  }
  const { error } = await db.from('group_students')
    .update({ monthly_fee: override })
    .eq('group_id', groupId)
    .eq('student_id', studentId)
  if (error) throwDbError(error, 'domain.error.dataLoadFailed')
}

export async function updateStudent(id, updates) {
  const patch = { action: 'update' }
  if (updates.name != null) patch.name = updates.name
  if (updates.patronymic != null) patch.patronymic = String(updates.patronymic).trim()
  if (updates.phone != null) patch.phone = normalizePhone(updates.phone)
  const parentPacked = parentPhoneForDb(updates)
  if (parentPacked !== undefined) patch.parent_phone = parentPacked
  if (updates.joinedAt != null) patch.joined_at = updates.joinedAt
  if (updates.username != null) patch.username = updates.username
  if (updates.groupIds) patch.group_ids = updates.groupIds
  const { error } = await requireClient().functions.invoke(`students/${encodeURIComponent(id)}`, { body: patch })
  if (error) throw error
}

export async function revealStudentPassword(id) {
  const { data, error } = await requireClient().functions.invoke(
    `students/${encodeURIComponent(id)}/password/reveal`,
    { body: {} },
  )
  if (error) throw error
  if (!data?.password) throw new Error('Parolni ko‘rsatib bo‘lmadi.')
  return data.password
}

export async function changeStudentPassword(id, { password, username }) {
  const { data, error } = await requireClient().functions.invoke(
    `students/${encodeURIComponent(id)}/password`,
    { body: { password, username } },
  )
  if (error) throw error
  return data?.data
}

export async function resetUserCredentials(user) {
  const db = requireClient()
  const password = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('')
  let username = user.username || ''
  if (!username) {
    const { data, error } = await db.from('profiles').select('username').eq('id', user.id).maybeSingle()
    if (error) throw error
    username = data?.username || ''
  }
  if (!username) throw new Error('Foydalanuvchining login ma’lumoti topilmadi.')

  const { error } = await db.rpc('staff_set_user_password', {
    target_user: user.id,
    new_password: password,
  })
  if (error) throw new Error(error.message || 'Vaqtinchalik parolni o‘rnatib bo‘lmadi.')
  return { username, password }
}

export async function deleteStudent(id) {
  // Worker to‘lovlarni ism bilan saqlab qoladi va akkauntni bir amalda yopadi.
  const { error } = await requireClient().functions.invoke(`students/${encodeURIComponent(id)}`, {
    body: { action: 'delete' },
  })
  if (error) throw error
}

export async function deleteGroup(id) {
  const db = requireClient()
  // Guruh o‘chadi, lekin o‘quvchi to‘lovlari (payments) o‘chmaydi — moliya tarixi saqlanadi
  const { error } = await db.from('groups').delete().eq('id', id)
  if (error) throw error
}

export async function addPayment(payload) {
  const db = requireClient()
  const amount = Number(payload.amount)
  const month = Number(payload.month)
  const year = Number(payload.year)
  if (!payload.studentId) throw new Error(translate('domain.error.studentRequired'))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(translate('domain.error.amountPositive'))
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error(translate('domain.error.monthInvalid'))
  if (!Number.isInteger(year) || year < 2000) throw new Error(translate('domain.error.yearInvalid'))

  let studentName = String(payload.studentName || '').trim()
  if (!studentName) {
    const { data: student } = await db
      .from('students')
      .select('name')
      .eq('id', payload.studentId)
      .maybeSingle()
    studentName = student?.name || ''
  }

  const method = ['cash', 'card', 'transfer'].includes(payload.method) ? payload.method : null
  const { data, error } = await db.from('payments').insert({
    student_id: payload.studentId,
    student_name: studentName,
    amount,
    month,
    year,
    paid_at: payload.paidAt || new Date().toISOString(),
    ...(method ? { method } : {}),
  }).select().single()
  if (error) throw error
  return data ? mapPayment(data) : null
}

async function paymentRequest(path, options = {}) {
  const result = await authJson(path, {
    method: options.method || 'GET',
    body: options.body,
    fallbackError: translate('domain.error.dataLoadFailed'),
  })
  return result.data
}

export async function correctPayment(payload) {
  return paymentRequest('/api/payments/correct', { method: 'POST', body: payload })
}

export async function voidPayment(payload) {
  return paymentRequest('/api/payments/void', { method: 'POST', body: payload })
}

export async function paymentHistory(paymentId) {
  const query = paymentId ? `?payment_id=${encodeURIComponent(paymentId)}` : ''
  return paymentRequest(`/api/payments/history${query}`)
}

export async function updatePayment(id, payload) {
  return correctPayment({
    id,
    amount: Number(payload.amount),
    month: Number(payload.month),
    year: Number(payload.year),
    ...(payload.paidAt ? { paid_at: payload.paidAt } : {}),
    ...(payload.method ? { method: payload.method } : {}),
    ...(payload.note ? { note: payload.note } : {}),
    ...(payload.reason ? { reason: payload.reason } : {}),
  })
}

export async function deletePayment(id) {
  return voidPayment({ id, reason: 'Egasi tomonidan bekor qilindi.' })
}

export async function addSalaryPayment(payload) {
  const db = requireClient()
  const amount = Number(payload.amount)
  if (!payload.teacherId) throw new Error(translate('domain.error.teacherRequired'))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(translate('domain.error.amountPositive'))
  const { data, error } = await db.from('salary_payments').insert({
    teacher_id: payload.teacherId,
    amount,
    paid_at: payload.paidAt || new Date().toISOString(),
  }).select().single()
  if (error) throw error
  return data ? mapSalary(data) : null
}

export async function addExpense(payload) {
  const db = requireClient()
  const title = (payload.title || '').trim()
  const amount = Number(payload.amount)
  if (!title) throw new Error(translate('domain.error.titleRequired'))
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(translate('domain.error.amountPositive'))
  const { data, error } = await db.from('expenses').insert({
    title,
    amount,
    category: toStoredExpenseCategory(payload.category),
    date: payload.date || todayISO(),
    recorded_by: payload.recordedBy || null,
  }).select().single()
  if (error) throw error
  return data ? mapExpense(data) : null
}

export async function deleteExpense(id) {
  const db = requireClient()
  const { error } = await db.from('expenses').delete().eq('id', id)
  if (error) throw error
}

export async function saveLeave(payload) {
  return workerApiRequest('/api/leaves', {
    action: 'create',
    student_id: payload.studentId,
    group_id: payload.groupId,
    start_date: payload.startDate,
    end_date: payload.endDate,
    reason: payload.reason || '',
  })
}

export async function deleteLeave(id) {
  return workerApiRequest('/api/leaves', { action: 'delete', id })
}

export async function saveHoliday(payload) {
  return workerApiRequest('/api/holidays', {
    action: 'create',
    date: payload.date,
    group_id: payload.groupId || '',
    reason: payload.reason || '',
  })
}

export async function deleteHoliday(id) {
  return workerApiRequest('/api/holidays', { action: 'delete', id })
}

export async function markAttendance({ studentId, groupId, status, note, markedBy, overrideFace = false }) {
  const db = requireClient()
  if (!studentId || !groupId) throw new Error(translate('domain.error.attendanceSelectionRequired'))
  if (!['present', 'late', 'absent'].includes(status)) throw new Error(translate('domain.error.attendanceStatusInvalid'))
  const date = todayISO()
  const { error } = await db.from('attendance').upsert({
    student_id: studentId,
    group_id: groupId,
    date,
    status,
    note: note || '',
    marked_by: markedBy || null,
    marked_at: new Date().toISOString(),
    ...(overrideFace ? { override_face: true } : {}),
  }, { onConflict: 'student_id,group_id,date' })
  if (error) throw error
}

async function restoreSession(db, session) {
  if (session?.access_token) {
    await db.auth.setSession({ access_token: session.access_token })
    return
  }
  try {
    await db.auth.signOut({ scope: 'local' })
  } catch {
    /* ignore */
  }
}

async function upsertLinkedProfile(db, { userId, username, name, role, teacherId, studentId }) {
  const profileData = {
    id: userId,
    username,
    name,
    role,
    teacher_id: teacherId || null,
    student_id: studentId || null,
  }
  const { data: existing, error: selectError } = await db
    .from('profiles')
    .select('id, username, name, role, teacher_id, student_id')
    .eq('id', userId)
    .maybeSingle()
  if (selectError) throw selectError
  if (
    existing
    && existing.username === profileData.username
    && existing.name === profileData.name
    && existing.role === profileData.role
    && existing.teacher_id === profileData.teacher_id
    && existing.student_id === profileData.student_id
  ) return

  const result = existing
    ? await db.from('profiles').update(profileData).eq('id', userId)
    : await db.from('profiles').insert(profileData)
  const { error } = result
  if (error) throw error
}

/** Allaqachon Auth da bor loginni parol bilan tekshirib teacher_id ga bog‘lash */
async function linkExistingTeacherAccount(db, {
  username,
  password,
  name,
  teacherId,
  currentSession,
}) {
  const candidates = [
    usernameToEmail(username),
    ...usernameToEmailCandidates(username),
  ].filter(Boolean)
  const unique = [...new Set(candidates)]

  let authUser = null
  for (const email of unique) {
    const { data, error } = await db.auth.signInWithPassword({ email, password })
    if (!error && data.user) {
      authUser = data.user
      break
    }
  }

  await restoreSession(db, currentSession)

  if (!authUser) {
    throw new Error(translate('domain.error.usernameTaken'))
  }

  await upsertLinkedProfile(db, {
    userId: authUser.id,
    username,
    name,
    role: 'teacher',
    teacherId,
  })
  return authUser
}

async function createLinkedAccount({ username, password, name, role, teacherId = null, studentId = null }) {
  const db = requireClient()
  const uname = normalizeUsername(username)
  const email = usernameToEmail(uname)
  if (!uname || !password) throw new Error(translate('domain.error.credentialsRequired'))
  if (uname.length < 2) throw new Error(translate('domain.error.loginInvalid'))
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(translate('domain.error.passwordTooShort'))

  const { data: sessionData } = await db.auth.getSession()
  const currentSession = sessionData.session

  const { data, error } = await db.auth.signUp({
    email,
    password,
    options: {
      data: {
        username: uname,
        name,
        role,
        teacher_id: teacherId || '',
        student_id: studentId || '',
      },
    },
  })

  if (error) {
    const msg = error.message || ''
    if (/already|registered|exists/i.test(msg) && role === 'teacher' && teacherId) {
      return linkExistingTeacherAccount(db, {
        username: uname,
        password,
        name,
        teacherId,
        currentSession,
      })
    }
    await restoreSession(db, currentSession)
    if (/email.*invalid|invalid.*email/i.test(msg)) {
      throw new Error(translate('domain.error.loginInvalid'))
    }
    if (/already|registered|exists/i.test(msg)) {
      throw new Error(translate('domain.error.usernameTaken'))
    }
    throw error
  }

  if (!data.user) {
    await restoreSession(db, currentSession)
    throw new Error(translate('domain.error.userNotCreated'))
  }

  // Avval owner sessiyasini qaytarib, keyin profilni teacher_id bilan yozamiz
  await restoreSession(db, currentSession)

  await upsertLinkedProfile(db, {
    userId: data.user.id,
    username: uname,
    name,
    role,
    teacherId,
    studentId,
  })

  // Akkaunt yaratilgan bo‘lsa ham sessiyasiz foydalanuvchini tizimga kiritmaymiz.
  if (!data.session) {
    throw new Error(translate('domain.error.authEmailConfirmOn'))
  }

  return { ...data, teacherId: data.teacher_id }.user
}

export async function updateOwnCredentials({ username, password }) {
  const db = requireClient()
  const { data: authData, error: authError } = await db.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error(translate('domain.error.dataLoadFailed'))
  }

  const userId = authData.user.id
  const profile = mapProfile(authData.user)
  if (profile.role !== 'owner') {
    throw new Error(translate('domain.error.ownerOnlyCredentials'))
  }

  const uname = normalizeUsername(username)
  if (!uname || uname.length < 2) {
    throw new Error(translate('domain.error.loginInvalid'))
  }

  const nextPassword = String(password || '')
  if (nextPassword && nextPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(translate('domain.error.passwordTooShort'))
  }

  if (uname !== String(profile.username || '').toLowerCase()) {
    const { data: taken, error: takenError } = await db
      .from('profiles')
      .select('id')
      .eq('username', uname)
      .neq('id', userId)
      .maybeSingle()
    if (takenError) throw takenError
    if (taken?.id) throw new Error(translate('domain.error.usernameTaken'))

    const { error: profileError } = await db
      .from('profiles')
      .update({ username: uname })
      .eq('id', userId)
    if (profileError) {
      if (/unique|duplicate/i.test(profileError.message || '')) {
        throw new Error(translate('domain.error.usernameTaken'))
      }
      throw profileError
    }
  }

  if (nextPassword) {
    const { error: updateError } = await db.auth.updateUser({ password: nextPassword })
    if (updateError) {
      const { error: rpcError } = await db.rpc('staff_set_user_password', {
        target_user: userId,
        new_password: nextPassword,
      })
      if (rpcError) {
        throw new Error(rpcError.message || translate('domain.error.passwordChangeFailed'))
      }
    }
  }

  return { username: uname }
}

export async function addReceptionUser({ name, username, password }) {
  if (String(password).length < 12) throw new Error('Qabulxona paroli kamida 12 belgidan iborat bo‘lishi kerak.')
  return createLinkedAccount({
    name,
    username,
    password,
    role: 'reception',
  })
}

export async function setReceptionActive(id, isActive) {
  const { error } = await requireClient().rpc('staff_set_user_active', {
    target_user: id,
    is_active: Boolean(isActive),
  })
  if (error) throw error
}

export async function updateReceptionUser({ id, name, username }) {
  const { error } = await requireClient().rpc('staff_update_reception_profile', {
    target_user: id,
    name: String(name || '').trim(),
    username: normalizeUsername(username),
  })
  if (error) throw error
}

export async function previewScheduleChange(payload) {
  return workerApiRequest('/api/schedule/preview', payload)
}

export async function createScheduleChange(payload) {
  return workerApiRequest('/api/schedule/changes', payload)
}

export async function undoScheduleChange(changeId) {
  return workerApiRequest(`/api/schedule/changes/${encodeURIComponent(changeId)}/undo`, {})
}

export async function getScheduleChangeHistory(groupId) {
  return workerApiRequest(`/api/schedule/history?group_id=${encodeURIComponent(groupId)}`)
}

export async function scheduleHistory(groupId) {
  return getScheduleChangeHistory(groupId)
}

export async function getScheduleNotifications() {
  return workerApiRequest('/api/notifications')
}

export async function resendScheduleNotification(notificationId) {
  return workerApiRequest(`/api/schedule/notifications/${encodeURIComponent(notificationId)}/resend`, {})
}

export { currentMonthYear }
