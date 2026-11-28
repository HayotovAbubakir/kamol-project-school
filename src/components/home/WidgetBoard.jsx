import { Check, GripVertical, LayoutGrid, RotateCcw } from 'lucide-react'
import { Children, createContext, isValidElement, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'

const WidgetEditContext = createContext(false)
export function useWidgetEditing() {
  return useContext(WidgetEditContext)
}

function loadLayout(key, defaults) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null')
    if (!Array.isArray(raw)) return defaults
    const byId = new Map(defaults.map((item) => [item.id, item]))
    const next = []
    for (const item of raw) {
      const base = byId.get(item.id)
      if (!base) continue
      next.push({
        ...base,
        w: clamp(item.w, base.minW || 1, base.maxW || 4),
        h: clamp(item.h, base.minH || 1, base.maxH || 3),
      })
    }
    for (const item of defaults) {
      if (!next.some((row) => row.id === item.id)) next.push(item)
    }
    return next
  } catch {
    return defaults
  }
}

function clamp(value, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.round(n)))
}

function sizeOptions(item) {
  const minW = item.minW || 1
  const maxW = item.maxW || 4
  const minH = item.minH || 1
  const maxH = item.maxH || 2
  const options = []
  for (const w of [1, 2, 4]) {
    if (w < minW || w > maxW) continue
    for (const h of [1, 2]) {
      if (h < minH || h > maxH) continue
      options.push({ w, h })
    }
  }
  return options.length ? options : [{ w: item.w, h: item.h }]
}

/** Telefon ish stoli: kartalarni surish va o‘lchamini o‘zgartirish. */
export function WidgetBoard({ boardId, defaults, children }) {
  const { t } = useLanguage()
  const storageKey = `kamol-home-layout-${boardId}`
  const [items, setItems] = useState(() => loadLayout(storageKey, defaults))
  const [editing, setEditing] = useState(false)
  const [dragId, setDragId] = useState(null)
  const dragIdRef = useRef(null)
  const movedRef = useRef(false)

  const persist = useCallback((next) => {
    setItems(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }, [storageKey])

  const childMap = useMemo(() => {
    const map = new Map()
    Children.forEach(children, (child) => {
      if (isValidElement(child) && child.props.id) map.set(child.props.id, child)
    })
    return map
  }, [children])

  const move = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return
    setItems((current) => {
      const next = [...current]
      const from = next.findIndex((row) => row.id === fromId)
      const to = next.findIndex((row) => row.id === toId)
      if (from < 0 || to < 0) return current
      const [row] = next.splice(from, 1)
      next.splice(to, 0, row)
      try {
        localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }

  const resize = (id, w, h) => {
    persist(items.map((row) => (row.id === id ? { ...row, w, h } : row)))
  }

  const onPointerDown = (event, id) => {
    if (!editing || event.button) return
    if (event.target.closest('.widget-size-bar, .widget-size-btn')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragIdRef.current = id
    movedRef.current = false
    setDragId(id)
  }

  const onPointerMove = (event) => {
    if (!dragIdRef.current) return
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 2) movedRef.current = true
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('.widget-cell')
    const toId = under?.getAttribute('data-id')
    if (toId && toId !== dragIdRef.current) {
      move(dragIdRef.current, toId)
    }
  }

  const onPointerUp = () => {
    dragIdRef.current = null
    setDragId(null)
  }

  return (
    <WidgetEditContext.Provider value={editing}>
      <div className={`widget-board-wrap${editing ? ' is-editing' : ''}`}>
        <div className="widget-board-toolbar">
          {editing ? <p className="widget-board-hint">{t('home.layoutHint')}</p> : <span />}
          <div className="widget-board-actions">
            {editing ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => persist(defaults)}>
                <RotateCcw size={14} /> {t('home.layoutReset')}
              </button>
            ) : null}
            <button
              type="button"
              className={`btn btn-sm ${editing ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setEditing((value) => !value)}
            >
              {editing ? <Check size={14} /> : <LayoutGrid size={14} />}
              {editing ? t('home.layoutDone') : t('home.layoutEdit')}
            </button>
          </div>
        </div>
        <div className="widget-board">
          {items.map((item) => {
            const child = childMap.get(item.id)
            if (!child) return null
            return (
              <div
                key={item.id}
                data-id={item.id}
                data-w={item.w}
                data-h={item.h}
                className={`widget-cell${dragId === item.id ? ' is-dragging' : ''}${editing ? ' is-editable' : ''}`}
                onPointerDown={(event) => onPointerDown(event, item.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onClickCapture={(event) => {
                  if (editing || movedRef.current) {
                    if (movedRef.current) event.preventDefault()
                    if (movedRef.current) event.stopPropagation()
                    movedRef.current = false
                  }
                }}
              >
                {editing ? (
                  <div className="widget-cell-chrome">
                    <GripVertical size={16} className="widget-grip" aria-hidden />
                    <div className="widget-size-bar">
                      {sizeOptions(item).map((size) => (
                        <button
                          key={`${size.w}x${size.h}`}
                          type="button"
                          className={`widget-size-btn${item.w === size.w && item.h === size.h ? ' is-active' : ''}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            resize(item.id, size.w, size.h)
                          }}
                        >
                          {size.w}×{size.h}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="widget-cell-body">{child.props.children}</div>
              </div>
            )
          })}
        </div>
      </div>
    </WidgetEditContext.Provider>
  )
}

export function Widget({ children }) {
  return children
}