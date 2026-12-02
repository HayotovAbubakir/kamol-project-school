import { Backpack, Banknote, Check, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, RotateCcw, Trash2, Wallet, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PhoneInput from '../../components/PhoneInput'
import MoneyInput from '../../components/MoneyInput'
import Select from '../../components/Select'
import { PageEnter } from '../../components/motion/PageMotion'
import {
  Avatar,
  GlowButton,
  ListSearch,
  MasterDetail,
  MasterListItem,
  Modal,
  PageHeader,
  StatCard,
  StatusBadge,
} from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useData } from '../../context/DataContext'
import { useDialog } from '../../context/DialogContext'
import { useLanguage } from '../../context/LanguageContext'
import { amountPaidForMonth, isStudentDebtor, remainingFee, studentPaidForMonth } from '../../lib/store'
import { parseParentPhones, formatPhoneDisplay, isCompletePhone, isEmptyPhone, phoneFieldState } from '../../lib/phone'
import { changeStudentPassword, revealStudentPassword } from '../../lib/api'
import { matchesSearch, studentSearchFields } from '../../lib/search'
import { translate as tr } from '../../i18n/runtime'
import { currentMonthYear, formatDate, formatMoney, formatPhone, formatTimeOfDay, joinDisplayName, joinPersonName, splitPersonName, todayISO, weekdayNameFromIso } from '../../lib/utils'
import { loginBaseFromName } from '../../../shared/account-credentials.js'
import FaceCapture from '../../components/face/FaceCapture.jsx'
import FacePhotosPanel from '../../components/face/FacePhotosPanel.jsx'
import { FACE_ID_ENABLED } from '../../lib/faceFeature.js'
import { canAccessTable } from '../../../shared/role-permissions.js'
import { useSiteFaceLabels } from '../../components/face/useSiteFaceLabels.js'
import { faceApi } from '../../lib/faceApi.js'
import AttendanceSourceTag from '../../components/face/AttendanceSourceTag.jsx'

const ATTENDANCE_STATUS = {
  present: 'admin.status.present',
  late: 'admin.status.late',
  absent: 'admin.status.absent',
}

const emptyForm = () => ({
  firstName: '',
  lastName: '',
  patronymic: '',
  username: '',
  autoUsername: true,
  password: '',
  phone: '',
  fatherPhone: '',
  motherPhone: '',
  groupIds: [],
})

export default function AdminStudents() {
  const { data, addStudent, updateStudent, updateStudentGroupFee, deleteStudent, addPayment, updatePayment, deletePayment } = useData()
  const { user } = useAuth()
  const { confirm, alert } = useDialog()
  const { t } = useLanguage()
  const [searchParams, setSearchParams] = useSearchParams()
  const { month, year } = currentMonthYear()
  const [selectedId, setSelectedId] = useState(() => searchParams.get('id') || null)
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editingPayment, setEditingPayment] = useState(null)
  const [loginCopied, setLoginCopied] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [paying, setPaying] = useState(false)
  const [addGroupId, setAddGroupId] = useState('')
  const [groupBusy, setGroupBusy] = useState(false)
  const [feeDrafts, setFeeDrafts] = useState({})
  const canEditGroupFee = canAccessTable(user?.role, 'group_students', 'update')
  const [search, setSearch] = useState('')
  const [revealedPassword, setRevealedPassword] = useState('')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordForm, setPasswordForm] = useState({ username: '', password: '' })
  const [passwordSaving, setPasswordSaving] = useState(false)
  const passwordTimer = useRef(null)
  const faceLabels = useSiteFaceLabels()
  const [faceShots, setFaceShots] = useState({})
  const [faceCaptureKey, setFaceCaptureKey] = useState(0)
  const [attendanceYear, setAttendanceYear] = useState(year)
  const [attendanceMonth, setAttendanceMonth] = useState(month)

  const paidCount = useMemo(
    () => data.students.filter((s) => {
      const fee = Number(s.monthlyFee) || 0
      if (fee <= 0) return false
      return studentPaidForMonth(data.payments, s.id, month, year, fee)
    }).length,
    [data.students, data.payments, month, year],
  )
  const debtorCount = useMemo(
    () => data.students.filter((s) => isStudentDebtor(data.payments, s.id, month, year, s.monthlyFee)).length,
    [data.students, data.payments, month, year],
  )

  const filteredStudents = useMemo(
    () => data.students.filter((s) => matchesSearch(search, studentSearchFields(s, data.groups))),
    [data.students, data.groups, search],
  )

  useEffect(() => {
    if (!search.trim()) return
    if (!filteredStudents.length) return
    if (!filteredStudents.some((s) => s.id === selectedId)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(filteredStudents[0].id)
    }
  }, [search, filteredStudents, selectedId])

  const selected = data.students.find((s) => s.id === selectedId) ?? filteredStudents[0] ?? null
  const feeContext = { leaves: data.leaves, attendance: data.attendance, holidays: data.holidays }
  const selectedDue = selected ? remainingFee(selected, data.payments, month, year, data.groups, feeContext) : 0

  async function revealPassword() {
    if (!selected) return
    try {
      const password = await revealStudentPassword(selected.id)
      setRevealedPassword(password)
      if (passwordTimer.current) window.clearTimeout(passwordTimer.current)
      passwordTimer.current = window.setTimeout(() => setRevealedPassword(''), 8000)
    } catch (revealError) {
      await alert({ message: revealError.message || 'Parolni ko‘rsatib bo‘lmadi.', tone: 'danger' })
    }
  }

  async function saveStudentPassword(event) {
    event.preventDefault()
    if (!selected || passwordSaving) return
    setPasswordSaving(true)
    try {
      await changeStudentPassword(selected.id, passwordForm)
      setPasswordOpen(false)
      setPasswordForm({ username: selected.username || '', password: '' })
      setRevealedPassword('')
      await alert({ message: 'O‘quvchi login va paroli yangilandi.' })
    } catch (passwordError) {
      setError(passwordError.message || 'Parolni o‘zgartirib bo‘lmadi.')
    } finally {
      setPasswordSaving(false)
    }
  }

  async function copyLogin() {
    if (!selected?.username) return
    try {
      await navigator.clipboard.writeText(selected.username)
      setLoginCopied(true)
      window.setTimeout(() => setLoginCopied(false), 1500)
    } catch (copyError) {
      await alert({ message: copyError.message || 'Loginni nusxalab bo‘lmadi.', tone: 'danger' })
    }
  }

  function openPasswordModal() {
    if (!selected) return
    setPasswordForm({ username: selected.username || '', password: '' })
    setError('')
    setPasswordOpen(true)
  }

  useEffect(() => {
    const fromQuery = searchParams.get('id')
    if (!fromQuery) return
    if (!data.students.length) return
    if (data.students.some((s) => s.id === fromQuery)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(fromQuery)
    }
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
  }, [searchParams, data.students, setSearchParams])

  useEffect(() => {
    if (!payOpen || !selected) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPayAmount(String(Math.max(0, Math.round(editingPayment?.amount ?? selectedDue))))
  }, [payOpen, selected, selectedDue, editingPayment])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAddGroupId('')
    setRevealedPassword('')
    setLoginCopied(false)
    if (passwordTimer.current) window.clearTimeout(passwordTimer.current)
  }, [selected?.id])

  const feeSyncKey = selected
    ? `${selected.id}:${(selected.groupIds || []).map((id) => {
      const group = data.groups.find((g) => g.id === id)
      const override = selected.groupFees?.[id]
      return `${id}:${override ?? group?.monthlyFee ?? 0}`
    }).join('|')}`
    : ''

  useEffect(() => {
    if (!selected) {
      setFeeDrafts({})
      return
    }
    const next = {}
    for (const groupId of selected.groupIds || []) {
      const group = data.groups.find((g) => g.id === groupId)
      const override = selected.groupFees?.[groupId]
      next[groupId] = override != null ? override : (Number(group?.monthlyFee) || 0)
    }
    setFeeDrafts(next)
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- faqat saqlangan narx/a’zolik o‘zgaganda
  }, [feeSyncKey])

  useEffect(() => () => {
    if (passwordTimer.current) window.clearTimeout(passwordTimer.current)
  }, [])

  const setStudentGroups = async (student, nextIds) => {
    setGroupBusy(true)
    try {
      await updateStudent(student.id, { groupIds: nextIds })
    } catch (err) {
      await alert({ message: err.message || t('admin.error.saveFailed'), tone: 'danger' })
    } finally {
      setGroupBusy(false)
    }
  }

  const addStudentToGroup = async (groupId) => {
    if (!selected || !groupId || groupBusy) return
    if ((selected.groupIds || []).includes(groupId)) return
    await setStudentGroups(selected, [...(selected.groupIds || []), groupId])
    setAddGroupId('')
  }

  const removeStudentFromGroup = async (groupId) => {
    if (!selected || groupBusy) return
    const group = data.groups.find((g) => g.id === groupId)
    const ok = await confirm({
      message: t('admin.confirm.removeFromGroup', {
        student: selected.name,
        group: group?.name || '—',
      }),
      confirmLabel: t('admin.group.removeStudent'),
      tone: 'danger',
      delaySeconds: 5,
    })
    if (!ok) return
    await setStudentGroups(
      selected,
      (selected.groupIds || []).filter((id) => id !== groupId),
    )
  }

  const saveStudentGroupFee = async (group) => {
    if (!selected || !group || groupBusy) return
    const groupDefault = Number(group.monthlyFee) || 0
    const hasOverride = selected.groupFees?.[group.id] != null
    const current = hasOverride ? Number(selected.groupFees[group.id]) : groupDefault
    const draft = Number(feeDrafts[group.id])
    const amount = Number.isFinite(draft) && draft >= 0 ? draft : 0
    const wantsOverride = amount !== groupDefault
    if (wantsOverride && hasOverride && amount === current) return
    if (!wantsOverride && !hasOverride) return
    setGroupBusy(true)
    try {
      await updateStudentGroupFee(selected.id, group.id, wantsOverride ? amount : null)
    } catch (err) {
      await alert({ message: err.message || t('admin.error.saveFailed'), tone: 'danger' })
    } finally {
      setGroupBusy(false)
    }
  }

  const resetStudentGroupFee = async (group) => {
    if (!selected || !group || groupBusy) return
    if (selected.groupFees?.[group.id] == null) return
    setGroupBusy(true)
    try {
      await updateStudentGroupFee(selected.id, group.id, null)
    } catch (err) {
      await alert({ message: err.message || t('admin.error.saveFailed'), tone: 'danger' })
    } finally {
      setGroupBusy(false)
    }
  }

  const toggleGroup = (groupId) => {
    setForm((prev) => ({
      ...prev,
      groupIds: prev.groupIds.includes(groupId)
        ? prev.groupIds.filter((id) => id !== groupId)
        : [...prev.groupIds, groupId],
    }))
  }

  const openCreate = () => {
    setEditingId(null)
    setError('')
    setForm(emptyForm())
    setFaceShots({})
    setFaceCaptureKey((value) => value + 1)
    setOpen(true)
  }

  const openEdit = (student) => {
    const parents = parseParentPhones(student.parentPhone)
    const { firstName, lastName } = splitPersonName(student.name)
    setEditingId(student.id)
    setError('')
    setForm({
      firstName,
      lastName,
      patronymic: student.patronymic || '',
      username: student.username || '',
      autoUsername: false,
      password: '',
      phone: student.phone || '',
      fatherPhone: parents.fatherPhone,
      motherPhone: parents.motherPhone,
      groupIds: [...(student.groupIds || [])],
    })
    setOpen(true)
  }

  const openPay = () => {
    if (!selected) return
    if (selectedDue <= 0) {
      alert({ message: t('admin.payment.alreadyPaid'), tone: 'default' })
      return
    }
    setEditingPayment(null)
    setError('')
    setPayOpen(true)
  }

  const openPaymentEdit = (payment) => {
    setEditingPayment(payment)
    setError('')
    setPayOpen(true)
  }

  const removePaymentRecord = async (payment) => {
    if (user?.role !== 'owner') return
    const confirmed = await confirm({
      message: `${formatMoney(payment.amount)} to‘lovni bekor qilmoqchimisiz? Yozuv tarixda “bekor qilingan” bo‘lib qoladi va qarzdorlik qayta hisoblanadi.`,
      confirmLabel: 'Bekor qilish',
      tone: 'danger',
    })
    if (!confirmed) return
    try {
      await deletePayment(payment.id)
    } catch (deleteError) {
      await alert({ message: deleteError.message || 'To‘lovni o‘chirib bo‘lmadi.', tone: 'danger' })
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    const patronymic = form.patronymic.trim()
    if (!firstName || !lastName) {
      setError(t('domain.error.studentNameRequired'))
      return
    }
    if (patronymic.length < 2) {
      setError(t('domain.error.patronymicRequired'))
      return
    }
    if (isEmptyPhone(form.phone)) {
      setError(t('domain.error.phoneRequired'))
      return
    }
    if (!isCompletePhone(form.phone)) {
      setError(t('domain.error.phoneIncomplete'))
      return
    }
    if (phoneFieldState(form.fatherPhone) === 'incomplete') {
      setError(t('domain.error.fatherPhoneIncomplete'))
      return
    }
    if (phoneFieldState(form.motherPhone) === 'incomplete') {
      setError(t('domain.error.motherPhoneIncomplete'))
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: joinPersonName(firstName, lastName),
        patronymic,
        phone: form.phone,
        username: form.username || loginBaseFromName(joinPersonName(firstName, lastName)),
        autoUsername: form.autoUsername,
        password: form.password,
        fatherPhone: isEmptyPhone(form.fatherPhone) ? '' : form.fatherPhone,
        motherPhone: isEmptyPhone(form.motherPhone) ? '' : form.motherPhone,
        groupIds: form.groupIds,
        // Qo‘shilgan sana faqat yaratishda o‘rnatiladi; tahrirlash uni o‘zgartirmaydi.
        ...(editingId ? {} : { joinedAt: todayISO() }),
      }
      if (editingId) {
        await updateStudent(editingId, payload)
      } else {
        const created = await addStudent(payload)
        if (created?.id) setSelectedId(created.id)
        if (created?.id && Object.keys(faceShots).length) {
          try {
            await faceApi.uploadShots(created.id, faceShots)
          } catch (faceError) {
            await alert({ message: `${faceLabels.uploadFailed()}: ${faceError.message}`, tone: 'danger' })
          }
        }
      }
      setForm(emptyForm())
      setFaceShots({})
      setOpen(false)
      setEditingId(null)
    } catch (err) {
      setError(err.message || t('admin.error.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (student) => {
    const ok = await confirm({
      message: t('admin.confirm.delete', { name: student.name }),
      confirmLabel: t('dialog.yesDelete'),
      tone: 'danger',
      delaySeconds: 5,
    })
    if (!ok) return
    try {
      await deleteStudent(student.id)
      setSelectedId(null)
    } catch (err) {
      await alert({ message: err.message || t('admin.error.deleteFailed'), tone: 'danger' })
    }
  }

  const submitPayment = async (e) => {
    e.preventDefault()
    if (!selected) return
    const amount = Number(payAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('admin.payment.amountInvalid'))
      return
    }
    if (!editingPayment && amount > selectedDue) {
      setError(t('admin.payment.amountTooHigh', { amount: formatMoney(selectedDue) }))
      return
    }

    setError('')
    setPaying(true)
    try {
      if (editingPayment) {
        await updatePayment(editingPayment.id, {
          amount,
          month: editingPayment.month,
          year: editingPayment.year,
          paidAt: editingPayment.paidAt,
        })
      } else {
        await addPayment({
          studentId: selected.id,
          studentName: selected.name,
          amount,
          month,
          year,
          recordedBy: user.id,
        })
      }
      setPayOpen(false)
      setEditingPayment(null)
      await alert({ message: editingPayment ? 'To‘lov yangilandi.' : t('admin.payment.success'), tone: 'default' })
    } catch (err) {
      setError(err.message || t('admin.payment.saveFailed'))
    } finally {
      setPaying(false)
    }
  }

  const renderDetail = () => {
    if (!selected) {
      return <div className="master-detail-empty">{t('admin.student.select')}</div>
    }

    const fee = Number(selected.monthlyFee) || 0
    const hasFee = fee > 0
    const paid = studentPaidForMonth(data.payments, selected.id, month, year, fee)
    const paidAmount = amountPaidForMonth(data.payments, selected.id, month, year)
    const due = remainingFee(selected, data.payments, month, year, data.groups, { leaves: data.leaves, attendance: data.attendance, holidays: data.holidays })
    const groups = (selected.groupIds || [])
      .map((id) => data.groups.find((g) => g.id === id))
      .filter(Boolean)
    const availableGroups = data.groups.filter((g) => !(selected.groupIds || []).includes(g.id))
    const payments = data.payments
      .filter((payment) => payment.studentId === selected.id)
      .sort((left, right) => String(right.paidAt).localeCompare(String(left.paidAt)))
    const attendancePrefix = `${attendanceYear}-${String(attendanceMonth).padStart(2, '0')}`
    const monthAttendance = data.attendance
      .filter((row) => row.studentId === selected.id && String(row.date).startsWith(attendancePrefix))
      .sort((left, right) => String(right.date).localeCompare(String(left.date)))
    const monthVisits = (data.campusVisits || [])
      .filter((row) => (row.studentId || row.student_id) === selected.id && String(row.date).startsWith(attendancePrefix))
      .sort((left, right) => String(right.date).localeCompare(String(left.date)))
    const joinYear = Number(String(selected.joinedAt || '').slice(0, 4)) || year
    const attendanceYearOptions = []
    for (let item = year; item >= joinYear && attendanceYearOptions.length < 12; item -= 1) {
      attendanceYearOptions.push(item)
    }

    return (
      <div className="student-card">
        <header className="student-card-head">
          <Avatar name={selected.name} />
          <div className="student-card-id">
            <h2>{joinDisplayName(selected.name, selected.patronymic)}</h2>
            <p>{selected.phone ? formatPhone(selected.phone) : t('admin.student.phoneMissing')}</p>
            {groups.length > 0 && (
              <div className="student-card-chips">
                {groups.map((g) => <span key={g.id} className="student-card-chip">{g.name}</span>)}
              </div>
            )}
          </div>
          <StatusBadge tone={!hasFee ? 'neutral' : paid ? 'success' : paidAmount > 0 ? 'warning' : 'danger'}>
            {!hasFee
              ? t('admin.group.notAssigned')
              : paid
                ? t('admin.status.paid')
                : paidAmount > 0
                  ? t('admin.status.partial')
                  : t('admin.status.unpaid')}
          </StatusBadge>
        </header>

        <div className="student-card-money">
          <div>
            <span>{t('admin.label.monthlyFee')}</span>
            <strong>{formatMoney(selected.monthlyFee)}</strong>
          </div>
          <div>
            <span>{t('admin.label.paidThisMonth')}</span>
            <strong>{formatMoney(paidAmount)}</strong>
          </div>
          <div>
            <span>{t('admin.label.remaining')}</span>
            <strong className={due > 0 ? 'money-text money-text-danger' : ''}>{formatMoney(due)}</strong>
          </div>
        </div>

        <div className="student-card-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={openPay} disabled={due <= 0}>
            <Banknote size={15} /> {t('admin.action.markPaid')}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => openEdit(selected)}>
            <Pencil size={15} /> {t('common.edit')}
          </button>
          <div className="student-card-actions-end">
            <button type="button" className="btn btn-outline btn-sm" onClick={openPasswordModal}>
              <KeyRound size={15} /> {tr('Login / parol')}
            </button>
            {user?.role === 'owner' && (
              <button
                type="button"
                className="btn btn-outline btn-sm btn-icon-only student-card-delete"
                onClick={() => remove(selected)}
                aria-label={t('common.delete')}
                title={t('common.delete')}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>

        {(() => {
          const { fatherPhone, motherPhone } = parseParentPhones(selected.parentPhone)
          return (
            <dl className="student-card-info">
              <div>
                <dt>{tr('Login')}</dt>
                <dd><strong>{selected.username || '—'}</strong></dd>
                {selected.username ? (
                  <button type="button" className="student-card-icon-btn" onClick={copyLogin} aria-label={tr('Nusxalash')} title={tr('Nusxalash')}>
                    {loginCopied ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                ) : <span />}
              </div>
              <div>
                <dt>{tr('Parol')}</dt>
                <dd>
                  {revealedPassword
                    ? <strong aria-live="polite">{revealedPassword}</strong>
                    : <strong className="student-card-secret" aria-label={tr('Parol yashirilgan')}>••••••••</strong>}
                </dd>
                <button
                  type="button"
                  className="student-card-icon-btn"
                  onClick={revealedPassword ? () => setRevealedPassword('') : revealPassword}
                  aria-label={revealedPassword ? tr('Parolni yashirish') : tr('Parolni ko‘rsatish')}
                  title={revealedPassword ? tr('Parolni yashirish') : tr('Parolni ko‘rsatish')}
                >
                  {revealedPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <div>
                <dt>{t('admin.label.studentPhone')}</dt>
                <dd>{selected.phone ? formatPhoneDisplay(selected.phone) : t('admin.student.phoneMissing')}</dd>
                <span />
              </div>
              {selected.patronymic ? (
                <div>
                  <dt>{t('admin.label.patronymic')}</dt>
                  <dd>{selected.patronymic}</dd>
                  <span />
                </div>
              ) : null}
              {fatherPhone ? (
                <div>
                  <dt>{t('admin.label.fatherPhone')}</dt>
                  <dd>{formatPhoneDisplay(fatherPhone)}</dd>
                  <span />
                </div>
              ) : null}
              {motherPhone ? (
                <div>
                  <dt>{t('admin.label.motherPhone')}</dt>
                  <dd>{formatPhoneDisplay(motherPhone)}</dd>
                  <span />
                </div>
              ) : null}
            </dl>
          )
        })()}

        {FACE_ID_ENABLED && (
          <FacePhotosPanel
            key={selected.id}
            studentId={selected.id}
            labels={faceLabels}
            confirm={(message) => confirm({ message, confirmLabel: faceLabels.delete(), tone: 'danger' })}
          />
        )}

        <section className="student-card-section" aria-label={tr('To‘lovlar tarixi')}>
          <h3>{tr('To‘lovlar tarixi')}</h3>
          {payments.length ? (
            <ul className="student-payments">
              {payments.map((payment) => (
                <li key={payment.id} className={payment.voidedAt ? 'is-voided' : undefined}>
                  <div className="student-payment-main">
                    <strong>{formatMoney(payment.amount)}</strong>
                    <span>{payment.month}/{payment.year} · {formatDate(payment.paidAt)}</span>
                  </div>
                  {payment.voidedAt ? (
                    <StatusBadge tone="neutral">
                      {tr('Bekor qilingan')}{payment.voidReason ? ` · ${payment.voidReason}` : ''}
                    </StatusBadge>
                  ) : user?.role === 'owner' ? (
                    <div className="student-payment-actions">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => openPaymentEdit(payment)}>{tr('Tahrirlash')}</button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => removePaymentRecord(payment)}>{tr('Bekor qilish')}</button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="student-card-empty">{tr('To‘lov tarixi yo‘q.')}</p>}
        </section>

        <section className="student-card-section" aria-label={tr('Davomat')}>
          <h3>{tr('Davomat')}</h3>
          <div className="form-grid-2 student-card-attendance-filters">
            <div className="field">
              <label htmlFor="student-attendance-year">{tr('Yil')}</label>
              <select id="student-attendance-year" className="input" value={attendanceYear} onChange={(event) => setAttendanceYear(Number(event.target.value))}>
                {attendanceYearOptions.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="student-attendance-month">{tr('Oy')}</label>
              <select id="student-attendance-month" className="input" value={attendanceMonth} onChange={(event) => setAttendanceMonth(Number(event.target.value))}>
                {Array.from({ length: 12 }, (_, index) => index + 1).map((item) => (
                  <option key={item} value={item}>{String(item).padStart(2, '0')}</option>
                ))}
              </select>
            </div>
          </div>
          {monthAttendance.length ? (
            <ul className="student-payments">
              {monthAttendance.map((record) => {
                const group = data.groups.find((g) => g.id === record.groupId)
                const tone = record.status === 'present' ? 'success' : record.status === 'late' ? 'warning' : 'danger'
                return (
                  <li key={record.id}>
                    <div className="student-payment-main">
                      <strong>{formatDate(record.date)}</strong>
                      <span>
                        {weekdayNameFromIso(record.date)}
                        {group?.name ? ` · ${group.name}` : ''}
                        {(record.checkedInAt || record.checked_in_at) ? ` · ${formatTimeOfDay(record.checkedInAt || record.checked_in_at)}` : ''}
                      </span>
                    </div>
                    <StatusBadge tone={tone}>
                      {ATTENDANCE_STATUS[record.status] ? t(ATTENDANCE_STATUS[record.status]) : record.status}
                    </StatusBadge>
                    {FACE_ID_ENABLED ? <AttendanceSourceTag record={record} labels={faceLabels} /> : null}
                  </li>
                )
              })}
            </ul>
          ) : <p className="student-card-empty">{tr('Bu oyda davomat yo‘q.')}</p>}
          <p className="student-card-hint">{tr('Kunlik ro‘yxat: Davomat bo‘limi (bitta sana).')}</p>
        </section>

        <section className="student-card-section" aria-label={tr('Tashriflar')}>
          <h3>{tr('Tashriflar')}</h3>
          <p className="student-card-hint">{tr('Dars bo‘lmagan kunlarda maktabga kelish-ketish.')}</p>
          {monthVisits.length ? (
            <ul className="student-payments">
              {monthVisits.map((record) => {
                const arrived = formatTimeOfDay(record.checkedInAt || record.checked_in_at)
                const left = formatTimeOfDay(record.checkedOutAt || record.checked_out_at)
                return (
                  <li key={record.id}>
                    <div className="student-payment-main">
                      <strong>{formatDate(record.date)}</strong>
                      <span>
                        {arrived ? `${tr('Keldi')} ${arrived}` : ''}
                        {arrived && left ? ' · ' : ''}
                        {left ? `${tr('Ketdi')} ${left}` : ''}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : <p className="student-card-empty">{tr('Bu oyda tashrif yo‘q.')}</p>}
        </section>

        <section className="student-card-section student-groups-block" aria-label={t('admin.label.groups')}>
          <h3>{t('admin.label.groups')}</h3>
          {groups.length === 0 ? (
            <span className="student-groups-empty">{t('admin.group.notAssigned')}</span>
          ) : (
            <ul className="student-group-fee-list">
              {groups.map((g) => {
                const groupDefault = Number(g.monthlyFee) || 0
                const hasOverride = selected.groupFees?.[g.id] != null
                const draft = Number(feeDrafts[g.id])
                const amount = Number.isFinite(draft) && draft >= 0 ? draft : 0
                const dirty = hasOverride ? amount !== Number(selected.groupFees[g.id]) : amount !== groupDefault
                return (
                  <li key={g.id} className="student-group-fee-row">
                    <div className="student-group-fee-head">
                      <strong>{g.name}</strong>
                      <button
                        type="button"
                        className="student-group-remove"
                        disabled={groupBusy}
                        onClick={() => removeStudentFromGroup(g.id)}
                        aria-label={t('admin.group.removeStudent')}
                        title={t('admin.group.removeStudent')}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="student-group-fee-meta">
                      <span>{t('admin.student.groupPrice')}: {formatMoney(groupDefault)}</span>
                      {hasOverride ? (
                        <span className="student-group-fee-custom">{t('admin.student.customFee')}</span>
                      ) : null}
                    </div>
                    {canEditGroupFee ? (
                      <div className="student-group-fee-edit">
                        <MoneyInput
                          value={feeDrafts[g.id] ?? (hasOverride ? selected.groupFees[g.id] : groupDefault)}
                          onChange={(value) => setFeeDrafts((prev) => ({ ...prev, [g.id]: value }))}
                          disabled={groupBusy}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={groupBusy || !dirty}
                          onClick={() => saveStudentGroupFee(g)}
                        >
                          {t('common.save')}
                        </button>
                        {hasOverride ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={groupBusy}
                            onClick={() => resetStudentGroupFee(g)}
                          >
                            <RotateCcw size={14} /> {t('admin.student.resetGroupFee')}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <p className="student-group-fee-amount">{formatMoney(hasOverride ? selected.groupFees[g.id] : groupDefault)}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <p className="student-groups-hint">{t('admin.student.feeFromGroups')}</p>

          {data.groups.length === 0 ? (
            <p className="student-groups-empty">{t('admin.student.openGroupFirst')}</p>
          ) : availableGroups.length > 0 ? (
            <div className="student-groups-add-row">
              <Select
                value={addGroupId}
                disabled={groupBusy}
                onChange={(e) => setAddGroupId(e.target.value)}
                aria-label={t('admin.group.select')}
                options={[
                  { value: '', label: t('admin.group.select') },
                  ...availableGroups.map((g) => ({
                    value: g.id,
                    label: `${g.name} — ${formatMoney(g.monthlyFee || 0)}`,
                  })),
                ]}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!addGroupId || groupBusy}
                onClick={() => addStudentToGroup(addGroupId)}
              >
                <Plus size={14} /> {t('admin.action.addToGroup')}
              </button>
            </div>
          ) : null}
        </section>
      </div>
    )
  }

  return (
    <PageEnter>
      <PageHeader
        actions={
          <GlowButton className="btn-primary" onClick={openCreate}>
            <Plus size={16} /> {t('admin.action.addStudent')}
          </GlowButton>
        }
      />

      <div className="stat-grid stat-grid-3">
        <StatCard label={t('admin.label.students')} value={data.students.length} icon={Backpack} tone="default" />
        <StatCard label={t('admin.status.paidCount')} value={paidCount} icon={Wallet} tone="success" />
        <StatCard label={t('admin.status.debtor')} value={debtorCount} icon={Wallet} tone="danger" />
      </div>

      {data.students.length > 0 && (
        <MasterDetail
          list={(
            <>
              <ListSearch
                value={search}
                onChange={setSearch}
                placeholder={t('admin.search.students')}
              />
              {filteredStudents.length === 0 ? (
                <div className="master-list-empty">{t('common.searchNoResults')}</div>
              ) : (
                filteredStudents.map((student) => {
                  const fee = Number(student.monthlyFee) || 0
                  const hasFee = fee > 0
                  const paid = studentPaidForMonth(data.payments, student.id, month, year, fee)
                  const paidAmount = amountPaidForMonth(data.payments, student.id, month, year)
                  const active = (selectedId ?? filteredStudents[0]?.id) === student.id
                  return (
                    <MasterListItem
                      key={student.id}
                      active={active}
                      avatar={<Avatar name={student.name} size="sm" />}
                      title={student.name}
                      subtitle={student.phone ? formatPhone(student.phone) : t('admin.student.noPhone')}
                      badge={(
                        <StatusBadge tone={!hasFee ? 'neutral' : paid ? 'success' : paidAmount > 0 ? 'warning' : 'danger'}>
                          {!hasFee
                            ? t('admin.group.notAssigned')
                            : paid
                              ? t('admin.status.paid')
                              : paidAmount > 0
                                ? t('admin.status.partial')
                                : t('admin.status.debt')}
                        </StatusBadge>
                      )}
                      onClick={() => setSelectedId(student.id)}
                    />
                  )
                })
              )}
            </>
          )}
          detail={renderDetail()}
        />
      )}

      <Modal
        open={open}
        title={editingId ? t('admin.modal.editStudent') : t('admin.modal.newStudent')}
        onClose={() => setOpen(false)}
        size="lg"
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
            <button type="submit" form="student-form" className="btn btn-primary" disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        {error && !payOpen ? <div className="alert alert-error">{error}</div> : null}
        <form id="student-form" onSubmit={submit} className="entity-form">
          <section className="form-section">
            <header className="form-section-head">
              <strong>{t('admin.form.personal')}</strong>
            </header>
            <div className="form-grid-2">
              <div className="field">
                <label>{t('common.name')}</label>
                <input className="input" value={form.firstName} onChange={(e) => setForm((current) => ({ ...current, firstName: e.target.value, username: current.autoUsername ? loginBaseFromName(joinPersonName(e.target.value, current.lastName)) : current.username }))} required />
              </div>
              <div className="field">
                <label>{t('common.lastName')}</label>
                <input className="input" value={form.lastName} onChange={(e) => setForm((current) => ({ ...current, lastName: e.target.value, username: current.autoUsername ? loginBaseFromName(joinPersonName(current.firstName, e.target.value)) : current.username }))} required />
              </div>
              <div className="field">
                <label>{t('admin.label.patronymic')}</label>
                <input className="input" value={form.patronymic} onChange={(e) => setForm((current) => ({ ...current, patronymic: e.target.value }))} required minLength={2}  />
              </div>
              <div className="field">
                <label>Mini App login</label>
                <input className="input" value={form.username} onChange={(e) => setForm((current) => ({ ...current, username: e.target.value, autoUsername: false }))} required />
              </div>
              {!editingId && <div className="field">
                <label>O‘quvchi paroli (kamida 6 belgi)</label>
                <input type="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" minLength={6} required />
              </div>}
            </div>
          </section>

          <section className="form-section">
            <header className="form-section-head">
              <strong>{t('admin.form.contacts')}</strong>
            </header>
            <div className="field">
              <label>{t('common.phone')}</label>
              <PhoneInput
                value={form.phone}
                onChange={(phone) => setForm((prev) => ({ ...prev, phone }))}
                invalid={phoneFieldState(form.phone) === 'incomplete' || (Boolean(error) && isEmptyPhone(form.phone))}
              />
            </div>
            <div className="form-grid-2 form-grid-phones">
              <div className="field">
                <label>{t('admin.label.fatherPhone')} <span className="field-optional">({t('common.optional')})</span></label>
                <PhoneInput
                  value={form.fatherPhone}
                  onChange={(fatherPhone) => setForm((prev) => ({ ...prev, fatherPhone }))}
                  invalid={phoneFieldState(form.fatherPhone) === 'incomplete'}
                />
              </div>
              <div className="field">
                <label>{t('admin.label.motherPhone')} <span className="field-optional">({t('common.optional')})</span></label>
                <PhoneInput
                  value={form.motherPhone}
                  onChange={(motherPhone) => setForm((prev) => ({ ...prev, motherPhone }))}
                  invalid={phoneFieldState(form.motherPhone) === 'incomplete'}
                />
              </div>
            </div>
          </section>

          <section className="form-section">
            <header className="form-section-head">
              <strong>{t('admin.label.groups')}</strong>
            </header>
            <div className="student-group-list">
              {data.groups.length === 0 ? (
                <p className="student-groups-empty">{t('admin.student.openGroupFirst')}</p>
              ) : (
                data.groups.map((group) => (
                  <label key={group.id} className="student-group-chip">
                    <input type="checkbox" checked={form.groupIds.includes(group.id)} onChange={() => toggleGroup(group.id)} />
                    <span>{group.name}</span>
                    <em>{formatMoney(group.monthlyFee || 0)}</em>
                  </label>
                ))
              )}
            </div>
          </section>

          {FACE_ID_ENABLED && !editingId && (
            <section className="form-section">
              <header className="form-section-head">
                <strong>{faceLabels.title()}</strong>
                <span className="field-optional">({faceLabels.optional()})</span>
              </header>
              <FaceCapture key={faceCaptureKey} labels={faceLabels} onChange={setFaceShots} disabled={saving} />
            </section>
          )}
        </form>
      </Modal>

      <Modal
        open={passwordOpen}
        title={`${selected?.name || 'O‘quvchi'} — login va parol`}
        onClose={() => { setPasswordOpen(false); setPasswordForm({ username: '', password: '' }); setError('') }}
        actions={(
          <>
            <button type="button" className="btn btn-outline" onClick={() => { setPasswordOpen(false); setError('') }}>{t('common.cancel')}</button>
            <button type="submit" form="student-password-form" className="btn btn-primary" disabled={passwordSaving}>
              {passwordSaving ? t('common.saving') : 'Saqlash'}
            </button>
          </>
        )}
      >
        {error && passwordOpen && <div className="alert alert-error">{error}</div>}
        <form id="student-password-form" onSubmit={saveStudentPassword} className="entity-form">
          <div className="field"><label htmlFor="student-password-login">Login</label><input id="student-password-login" className="input" value={passwordForm.username} onChange={(event) => setPasswordForm({ ...passwordForm, username: event.target.value })} required /></div>
          <div className="field"><label htmlFor="student-password-new">Yangi parol (kamida 6 belgi)</label><input id="student-password-new" type="password" className="input" value={passwordForm.password} onChange={(event) => setPasswordForm({ ...passwordForm, password: event.target.value })} minLength={6} autoComplete="new-password" required /></div>
        </form>
      </Modal>

      <Modal
        open={payOpen}
        title={editingPayment ? 'To‘lovni tahrirlash' : t('admin.payment.modalTitle')}
        onClose={() => { setPayOpen(false); setEditingPayment(null); setError('') }}
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => { setPayOpen(false); setEditingPayment(null); setError('') }}>{t('common.cancel')}</button>
            <button type="submit" form="student-pay-form" className="btn btn-primary" disabled={paying}>
              {paying ? t('common.saving') : editingPayment ? 'Saqlash' : t('admin.action.markPaid')}
            </button>
          </>
        }
      >
        {error && payOpen ? <div className="alert alert-error">{error}</div> : null}
        <form id="student-pay-form" onSubmit={submitPayment}>
          <div className="field">
            <label htmlFor="student-pay-amount">{t('admin.payment.amount')}</label>
            <MoneyInput
              id="student-pay-amount"
              value={payAmount}
              onChange={setPayAmount}
              placeholder={String(Math.round(selectedDue))}
              required
            />
          </div>
        </form>
      </Modal>

    </PageEnter>
  )
}
