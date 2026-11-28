import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'kamol-ui-prefs-v2'
const LEGACY_KEY = 'kamol-ui-prefs-v1'

const DEFAULTS = {
  motion: 'minimal',
  surface: 'solid',
  density: 'normal',
  radius: 'round',
  backgroundFx: false,
  cards: true,
}

function readPrefs() {
  if (typeof window === 'undefined') return { ...DEFAULTS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY) || '{}'
    const saved = JSON.parse(raw)
    const density = ['compact', 'normal', 'comfort'].includes(saved.density)
      ? saved.density
      : (saved.cardSize === 'compact' ? 'compact' : saved.cardSize === 'wide' ? 'comfort' : 'normal')
    return {
      motion: saved.motion === 'smooth' ? 'smooth' : 'minimal',
      surface: saved.surface === 'glass' ? 'glass' : 'solid',
      density,
      radius: saved.radius === 'sharp' ? 'sharp' : 'round',
      backgroundFx: Boolean(saved.backgroundFx),
      cards: saved.cards !== false,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function applyToDocument(prefs) {
  const root = document.documentElement
  root.dataset.uiMotion = prefs.motion
  root.dataset.uiSurface = prefs.surface
  root.dataset.uiDensity = prefs.density
  root.dataset.uiRadius = prefs.radius
  root.dataset.uiBg = prefs.backgroundFx ? '1' : '0'
  root.dataset.uiCards = prefs.cards ? 'on' : 'off'
  root.classList.toggle('ui-motion-minimal', prefs.motion === 'minimal')
  root.classList.toggle('ui-surface-solid', prefs.surface === 'solid')
  root.classList.toggle('ui-surface-glass', prefs.surface === 'glass')
  root.classList.toggle('ui-density-compact', prefs.density === 'compact')
  root.classList.toggle('ui-density-comfort', prefs.density === 'comfort')
  root.classList.toggle('ui-radius-sharp', prefs.radius === 'sharp')
  root.classList.toggle('ui-cards-off', !prefs.cards)
}

const UiPreferencesContext = createContext(null)

export function UiPreferencesProvider({ children }) {
  const [prefs, setPrefsState] = useState(readPrefs)

  useEffect(() => {
    applyToDocument(prefs)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      /* ignore */
    }
  }, [prefs])

  const setPrefs = useCallback((patch) => {
    setPrefsState((current) => ({ ...current, ...patch }))
  }, [])

  const value = useMemo(() => ({ prefs, setPrefs, setPrefsState }), [prefs, setPrefs])

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>
}

export function useUiPreferences() {
  const ctx = useContext(UiPreferencesContext)
  if (!ctx) throw new Error('useUiPreferences outside provider')
  return ctx
}