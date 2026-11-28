/** Tez ishlash: default minimal animatsiya (UiPreferencesContext dataset). */
export function isUiMinimal() {
  if (typeof document === 'undefined') return true
  return document.documentElement.dataset.uiMotion !== 'smooth'
}