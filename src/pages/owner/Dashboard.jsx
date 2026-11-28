import { Copy, Hourglass, UserRound, UserX, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FinancePieChart, RevenueTrendChart } from '../../lib/lazyCharts'
import { PageEnter } from '../../components/motion/PageMotion'
import { Widget, WidgetBoard } from '../../components/home/WidgetBoard'
import { EmptyState, StatCard } from '../../components/ui'
import { useData } from '../../context/DataContext'
import { useLanguage } from '../../context/LanguageContext'
import {
  getDebtorCount,
  getFinanceBreakdown,
  getLast6MonthsTrend,
  getTodayAbsentCount,
  formatLessonTime,
  getTodayDayValue,
  getTodayLessons,
  getTashkentDateISO,
} from '../../lib/analytics'
import { getFinanceSummary } from '../../lib/store'
import { currentMonthYear, formatMoney } from '../../lib/utils'
import { translate as tr } from '../../i18n/runtime'

export default function OwnerDashboard() {
  const { data } = useData()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const isReception = pathname.startsWith('/reception')
  const base = isReception ? '/reception' : '/owner'
  const today = getTashkentDateISO()
  const { month, year } = currentMonthYear()
  const lessons = useMemo(() => getTodayLessons(data, { includeChanged: true }), [data])
  const debtorCount = useMemo(() => getDebtorCount(data, month, year), [data, month, year])
  const absentCount = useMemo(() => getTodayAbsentCount(data, today), [data, today])
  const finance = useMemo(() => getFinanceSummary(data), [data])
  const trend = useMemo(() => getLast6MonthsTrend(data), [data])
  const breakdown = useMemo(() => getFinanceBreakdown(data, month, year), [data, month, year])
  const [copied, setCopied] = useState(false)

  const copySchedule = async () => {
    const text = lessons
      .map((l) => `${formatLessonTime(l)}\t${l.group}\t${l.teacher}`)
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* ignore */
    }
  }

  const isSunday = getTodayDayValue() === 7
  const boardId = isReception ? 'reception-home' : 'owner-home'
  const defaults = isReception
    ? [
      { id: 'debtors', w: 2, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'absent', w: 2, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'lessons', w: 4, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
    ]
    : [
      { id: 'debtors', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'absent', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'paid', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'expected', w: 1, h: 1, minW: 1, maxW: 4, minH: 1, maxH: 2 },
      { id: 'lessons', w: 4, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
      { id: 'trend', w: 2, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
      { id: 'pie', w: 2, h: 2, minW: 2, maxW: 4, minH: 2, maxH: 2 },
    ]

  const lessonsPanel = (
    <section className="home-panel matte-panel home-lessons-panel">
      <div className="home-panel-head">
        <h2 className="home-panel-title">{t('owner.dashboard.todayLessons').toUpperCase()}</h2>
        <button
          type="button"
          className="home-copy-btn"
          onClick={copySchedule}
          aria-label={t('owner.dashboard.copySchedule')}
          title={copied ? t('common.copied') : t('common.copy')}
        >
          <Copy size={16} />
        </button>
      </div>
      {isSunday && !lessons.length ? (
        <EmptyState title={t('owner.schedule.dayOff')} />
      ) : lessons.length === 0 ? (
        <EmptyState title={t('owner.schedule.noLessons')} />
      ) : (
        <div className="home-lessons">
          <div className="home-lessons-grid">
            {lessons.map((lesson) => (
              <div key={lesson.id} className="home-lesson-row">
                <span className="home-lesson-time">{formatLessonTime(lesson)}</span>
                <span className="home-lesson-group">
                  {lesson.group}
                  {lesson.status === 'changed' && <span className="schedule-change-badge">{tr('O‘zgartirilgan')}</span>}
                  {lesson.status === 'cancelled' && <span className="schedule-cancel-badge">{tr('Bekor qilingan')}</span>}
                  {lesson.status === 'rescheduled' && <span className="schedule-change-badge">{tr('Ko‘chirilgan ·')} {lesson.newDate}</span>}
                </span>
                <span className="home-lesson-teacher">{lesson.teacher}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )

  return (
    <PageEnter className="home-page">
      <WidgetBoard boardId={boardId} defaults={defaults}>
        <Widget id="debtors">
          <StatCard
            label={t('owner.dashboard.debtors')}
            value={debtorCount}
            tone="danger"
            icon={UserRound}
            onClick={() => navigate(isReception ? `${base}/payments/debtors` : `${base}/finance/debtors`)}
          />
        </Widget>
        <Widget id="absent">
          <StatCard
            label={t('owner.dashboard.todayAbsent')}
            value={absentCount}
            tone="warning"
            icon={UserX}
            onClick={() => navigate(`${base}/attendance/absent-today`)}
          />
        </Widget>
        {!isReception ? (
          <Widget id="paid">
            <StatCard
              label={t('owner.finance.payments')}
              value={formatMoney(finance.studentIncome)}
              icon={Wallet}
              tone="success"
              onClick={() => navigate(`${base}/finance`)}
            />
          </Widget>
        ) : null}
        {!isReception ? (
          <Widget id="expected">
            <StatCard
              label={t('owner.finance.expected')}
              value={formatMoney(finance.expected)}
              icon={Hourglass}
              tone="default"
              onClick={() => navigate(`${base}/finance`)}
            />
          </Widget>
        ) : null}
        <Widget id="lessons">{lessonsPanel}</Widget>
        {!isReception ? (
          <Widget id="trend">
            <RevenueTrendChart data={trend} />
          </Widget>
        ) : null}
        {!isReception ? (
          <Widget id="pie">
            <FinancePieChart data={breakdown} />
          </Widget>
        ) : null}
      </WidgetBoard>
    </PageEnter>
  )
}
