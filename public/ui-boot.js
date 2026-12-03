try {
  var stored = localStorage.getItem('kamol-ui-prefs-v2') || localStorage.getItem('kamol-ui-prefs-v1') || '{}'
  var prefs = JSON.parse(stored)
  var root = document.documentElement
  root.dataset.uiMotion = prefs.motion === 'smooth' ? 'smooth' : 'minimal'
  root.dataset.uiSurface = prefs.surface === 'glass' ? 'glass' : 'solid'
  root.classList.toggle('ui-motion-minimal', root.dataset.uiMotion !== 'smooth')
  root.classList.toggle('ui-surface-solid', root.dataset.uiSurface === 'solid')
} catch {
  /* ignore broken saved prefs */
}
