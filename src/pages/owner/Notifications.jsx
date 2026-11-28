import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { PageEnter } from '../../components/motion/PageMotion'
import { EmptyState } from '../../components/ui'
import { useNotifications } from '../../context/NotificationContext'
import { useLanguage } from '../../context/LanguageContext'
import { addDaysISO, todayISO } from '../../lib/utils'

export default function OwnerNotifications() {
  const { getItemsForRange, dismissNotification, scheduleError } = useNotifications()
  const { t } = useLanguage()
  const today = todayISO()
  const [from, setFrom] = useState(() => addDaysISO(today, -30))
  const [to, setTo] = useState(today)
  const [preset, setPreset] = useState('month')

  const applyPreset = (days, name) => {
    setPreset(name)
    setTo(today)
    setFrom(addDaysISO(today, -days))
  }

  const items = useMemo(() => getItemsForRange(from, to), [getItemsForRange, from, to])

  return (
    <PageEnter>
      <div className="notif-page">
        {scheduleError ? <p className="schedule-change-error" role="alert">{scheduleError}</p> : null}
        <div className="notif-page-toolbar">
          <div className="notif-quick">
            <button
              type="button"
              className={`btn btn-outline btn-sm${preset === 'week' ? ' is-active' : ''}`}
              onClick={() => applyPreset(7, 'week')}
            >
              {t('owner.notifications.lastWeek')}
            </button>
            <button
              type="button"
              className={`btn btn-outline btn-sm${preset === 'month' ? ' is-active' : ''}`}
              onClick={() => applyPreset(30, 'month')}
            >
              {t('owner.notifications.lastMonth')}
            </button>
          </div>
          <div className="notif-range-pickers">
            <label className="notif-month-field">
              <span>{t('common.from')}</span>
              <input
                type="date"
                className="input"
                value={from}
                max={to || today}
                onChange={(event) => {
                  setPreset('')
                  setFrom(event.target.value || from)
                }}
              />
            </label>
            <label className="notif-month-field">
              <span>{t('common.to')}</span>
              <input
                type="date"
                className="input"
                value={to}
                min={from}
                max={today}
                onChange={(event) => {
                  setPreset('')
                  setTo(event.target.value || to)
                }}
              />
            </label>
          </div>
        </div>

        {items.length === 0 ? (
          <EmptyState title={t('owner.notifications.empty')} />
        ) : (
          <div className="notif-list">
            {items.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.id} className="insight-banner notif-item">
                  <div className="insight-icon">
                    <Icon size={18} />
                  </div>
                  <div className="notif-item-body">
                    <strong>{item.title}</strong>
                    <p>{item.text}</p>
                  </div>
                  <button
                    type="button"
                    className="notif-delete-btn"
                    onClick={() => dismissNotification(item.id)}
                    aria-label={t('owner.notifications.delete')}
                    title={t('owner.notifications.delete')}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </PageEnter>
  )
}
