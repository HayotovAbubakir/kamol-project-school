import { useLanguage } from '../context/LanguageContext'

export default function AppLoader({ label }) {
  const { t } = useLanguage()
  const resolvedLabel = label || t('common.loading')

  return (
    <div className="app-loader app-loader-lite" role="status" aria-live="polite">
      <div className="app-loader-spinner" aria-hidden />
      <p className="app-loader-label">{resolvedLabel}</p>
    </div>
  )
}