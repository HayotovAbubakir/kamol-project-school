import { Card } from '../ui.jsx'
import { money, monthName } from '../format.js'
import { t } from '../i18n.js'

export default function StudentFeeCard({ fee, onOpen }) {
  if (!fee || Number(fee.expected) <= 0) return null
  const unpaid = Number(fee.remaining) > 0
  const body = (
    <>
      <p className="text-xs font-semibold text-[var(--mini-muted)]">
        {unpaid ? t('Oylik to‘lov to‘lanmagan') : t('To‘liq to‘langan')}
      </p>
      <p className={`mt-1 text-2xl font-extrabold ${unpaid ? 'text-rose-400' : 'text-emerald-400'}`}>
        {unpaid ? money(fee.remaining) : t('To‘liq to‘langan')}
      </p>
      <p className="mt-1 text-xs text-[var(--mini-muted)]">
        {monthName(fee.month)} {fee.year} · {t('Oylik')} {money(fee.expected)} · {t('To‘langan')} {money(fee.paid)}
      </p>
    </>
  )
  if (!onOpen) return <Card>{body}</Card>
  return (
    <button type="button" className="mini-panel mini-pressable w-full rounded-3xl border p-4 text-left" onClick={onOpen}>
      {body}
    </button>
  )
}
