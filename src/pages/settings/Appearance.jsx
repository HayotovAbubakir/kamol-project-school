import { useRef, useState } from 'react'
import { ImagePlus, Languages, Moon, Square, Sun, LogOut } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { PageEnter } from '../../components/motion/PageMotion'
import AppearanceChoice from '../../components/home/AppearanceChoice'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useLanguage } from '../../context/LanguageContext'
import { useTheme } from '../../context/ThemeContext'
import { useUiPreferences } from '../../context/UiPreferencesContext'
import { useWallpaper } from '../../context/WallpaperContext'
import { LIVE_WALLPAPERS } from '../../lib/liveWallpapers'
import GlassPane from '../../components/GlassPane'

export default function AppearanceSettings() {
  const inputRef = useRef(null)
  const navigate = useNavigate()
  const { logout } = useAuth()
  const { confirm } = useDialog()
  const { language, setLanguage, t } = useLanguage()
  const { theme, setTheme } = useTheme()
  const { prefs, setPrefs } = useUiPreferences()
  const {
    url,
    kind,
    name,
    busy,
    activePreset,
    customActive,
    setPreset,
    activateCustom,
    setWallpaper,
    clearWallpaper,
  } = useWallpaper()
  const [error, setError] = useState('')

  const onPick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    try {
      await setWallpaper(file)
    } catch (err) {
      setError(err?.message || t('appearance.uploadFailed'))
    }
  }

  return (
    <PageEnter>
      <GlassPane className="card wallpaper-card" radius={22}>
        <section className="appearance-section">
          <h2 className="appearance-title appearance-title-with-icon">
            <Languages size={18} />
            {t('language.title')}
          </h2>
          <div className="language-options" role="group" aria-label={t('language.title')}>
            {(['uz', 'ru', 'en']).map((item) => (
              <button
                key={item}
                type="button"
                className={`theme-option${language === item ? ' active' : ''}`}
                onClick={() => setLanguage(item)}
                aria-pressed={language === item}
              >
                {t(`language.${item}`)}
              </button>
            ))}
          </div>
        </section>

        <section className="appearance-section appearance-divider-section">
          <h2 className="appearance-title">{t('appearance.interface')}</h2>
          <p className="appearance-hint">{t('appearance.layoutHint')}</p>
          <AppearanceChoice
            label={t('appearance.surface')}
            value={prefs.cards ? prefs.surface : 'off'}
            onChange={(value) => {
              if (value === 'off') setPrefs({ cards: false })
              else setPrefs({ cards: true, surface: value })
            }}
            options={[
              { value: 'solid', label: t('appearance.surfaceSolid') },
              { value: 'glass', label: t('appearance.surfaceGlass') },
              { value: 'off', label: t('appearance.surfaceOff') },
            ]}
          />
          <AppearanceChoice
            label={t('appearance.motion')}
            value={prefs.motion}
            onChange={(motion) => setPrefs({ motion })}
            options={[
              { value: 'minimal', label: t('appearance.motionMinimal') },
              { value: 'smooth', label: t('appearance.motionSmooth') },
            ]}
          />
          <AppearanceChoice
            label={t('appearance.density')}
            value={prefs.density}
            onChange={(density) => setPrefs({ density })}
            options={[
              { value: 'compact', label: t('appearance.densityCompact') },
              { value: 'normal', label: t('appearance.densityNormal') },
              { value: 'comfort', label: t('appearance.densityComfort') },
            ]}
          />
          <AppearanceChoice
            label={t('appearance.radius')}
            value={prefs.radius}
            onChange={(radius) => setPrefs({ radius })}
            options={[
              { value: 'sharp', label: t('appearance.radiusSharp'), icon: <Square size={14} /> },
              { value: 'round', label: t('appearance.radiusRound') },
            ]}
          />
          <AppearanceChoice
            label={t('appearance.backgroundFx')}
            value={prefs.backgroundFx ? 'on' : 'off'}
            onChange={(value) => setPrefs({ backgroundFx: value === 'on' })}
            options={[
              { value: 'off', label: t('appearance.motionMinimal') },
              { value: 'on', label: t('appearance.motionSmooth') },
            ]}
          />
        </section>

        <section className="appearance-section appearance-divider-section">
          <h2 className="appearance-title">{t('appearance.colorMode')}</h2>
          <div className="theme-options" role="group" aria-label={t('appearance.colorMode')}>
            <button
              type="button"
              className={`theme-option${theme === 'light' ? ' active' : ''}`}
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
            >
              <Sun size={18} />
              {t('appearance.light')}
            </button>
            <button
              type="button"
              className={`theme-option${theme === 'dark' ? ' active' : ''}`}
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
            >
              <Moon size={18} />
              {t('appearance.dark')}
            </button>
          </div>
        </section>

        <section className="appearance-section appearance-wallpaper-section">
          <h2 className="appearance-title">{t('appearance.liveWallpapers')}</h2>

          <div className="wallpaper-preset-grid">
            {LIVE_WALLPAPERS[theme].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`wallpaper-preset${(!url || !customActive) && activePreset === item.id ? ' active' : ''}`}
                onClick={() => setPreset(item.id)}
                aria-pressed={activePreset === item.id}
              >
                <span className={`wallpaper-preset-art live-preview-${item.id}`} />
                <span>{item.name}</span>
              </button>
            ))}
          </div>

          <div className="wallpaper-custom-head">
            <h3>{t('appearance.customWallpaper')}</h3>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*"
            hidden
            onChange={onPick}
          />

          {error ? <p className="wallpaper-error">{error}</p> : null}

          {url ? (
            <div className="wallpaper-preview">
              {kind === 'video' ? (
                <video
                  src={url}
                  muted
                  loop
                  playsInline
                  autoPlay
                  preload="metadata"
                  disablePictureInPicture
                />
              ) : (
                <img src={url} alt="" />
              )}
            </div>
          ) : (
            <div className={`wallpaper-preview wallpaper-preview-empty live-preview-${activePreset}`} />
          )}

          {name ? <p className="wallpaper-name">{name}</p> : null}

          <div className="wallpaper-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus size={16} />
              {busy ? t('common.loading') : t('appearance.imageOrVideo')}
            </button>
            {url ? (
              <>
                {!customActive ? (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={activateCustom}
                  >
                    {t('appearance.use')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy}
                  onClick={() => clearWallpaper()}
                >
                  {t('appearance.remove')}
                </button>
              </>
            ) : null}
          </div>
        </section>

        <section className="appearance-section appearance-divider-section appearance-logout-section">
          <button
            type="button"
            className="btn btn-outline btn-sm appearance-logout-btn"
            onClick={async () => {
              const ok = await confirm({
                message: t('appearance.logoutConfirm'),
                confirmLabel: t('nav.logout'),
                tone: 'danger',
              })
              if (!ok) return
              await logout()
              navigate('/login')
            }}
          >
            <LogOut size={16} />
            {t('nav.logout')}
          </button>
        </section>
      </GlassPane>
    </PageEnter>
  )
}
