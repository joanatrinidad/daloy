import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

const SHOW_DELAY = 350 // ms of hovering before a tooltip shows
const WARM_FOR = 400 // ms after one hides during which the next shows at once
const GAP = 8 // px between the element and its tooltip
const EDGE = 6 // px kept clear of the window's edges

// The element whose title to show for this target, if any. Form fields are
// skipped: we never title them, and Chrome may write its own autofill debug
// notes into their title.
function titled(target) {
  const el = target.closest('[title]')
  return el && !el.matches('input, select, textarea') ? el : null
}

function isKeyboardFocus(el) {
  try {
    return el.matches(':focus-visible')
  } catch {
    return false
  }
}

// One styled tooltip for the whole app, in place of the browser's plain one.
// It reads the ordinary title attributes the components already set: while
// an element is hovered or focused from the keyboard, its title is moved into
// this tooltip (so the browser's own doesn't show too) and put back after.
export default function Tooltips() {
  const id = useId()
  const [tip, setTip] = useState(null) // { text, rect }
  const tipRef = useRef(null)

  useEffect(() => {
    let anchor = null // the element whose title we're holding
    let text = ''
    let describedBy = null // the anchor's own aria-describedby, to restore
    let timer = 0
    let shown = false
    let suppressed = false // hidden by a click, Escape or scroll until left
    let lastHidden = 0

    const show = () => {
      if (!anchor || suppressed) return
      shown = true
      anchor.setAttribute('aria-describedby', describedBy ? `${describedBy} ${id}` : id)
      setTip({ text, rect: anchor.getBoundingClientRect() })
    }

    const hide = () => {
      clearTimeout(timer)
      if (shown) lastHidden = Date.now()
      shown = false
      setTip(null)
      if (anchor) {
        if (describedBy) anchor.setAttribute('aria-describedby', describedBy)
        else anchor.removeAttribute('aria-describedby')
      }
    }

    // React may set a new title while we hold the old one (a button whose
    // label changes once clicked): take it and show the new text.
    const titleWatch = new MutationObserver(() => {
      const next = anchor?.getAttribute('title')
      if (next == null) return
      anchor.removeAttribute('title')
      if (next === text) return
      text = next
      suppressed = false
      clearTimeout(timer)
      show()
    })
    // Hide when the element leaves the page (its window closed, say).
    const gone = new MutationObserver(() => anchor && !anchor.isConnected && end())

    const start = (el, delay) => {
      if (el === anchor) return
      end()
      const title = el.getAttribute('title')
      if (!title) return
      anchor = el
      text = title
      describedBy = el.getAttribute('aria-describedby')
      el.removeAttribute('title')
      titleWatch.observe(el, { attributes: true, attributeFilter: ['title'] })
      gone.observe(document.body, { childList: true, subtree: true })
      timer = setTimeout(show, Date.now() - lastHidden < WARM_FOR ? 0 : delay)
    }

    function end() {
      if (!anchor) return
      hide()
      titleWatch.disconnect()
      gone.disconnect()
      if (!anchor.hasAttribute('title')) anchor.setAttribute('title', text)
      anchor = null
      suppressed = false
    }

    const quiet = () => {
      if (!anchor) return
      suppressed = true
      hide()
    }

    const onOver = (e) => {
      if (e.pointerType === 'touch' || !(e.target instanceof Element)) return
      const el = titled(e.target)
      if (anchor?.contains(e.target) && !(el && anchor.contains(el))) return
      if (el) start(el, SHOW_DELAY)
      else end()
    }
    const onOut = (e) => {
      if (anchor && !anchor.contains(e.relatedTarget)) end()
    }
    const onFocusIn = (e) => {
      if (!(e.target instanceof Element) || !isKeyboardFocus(e.target)) return
      const el = titled(e.target)
      if (el) start(el, 0)
    }
    const onKey = (e) => e.key === 'Escape' && quiet()

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onOut)
    document.addEventListener('pointerdown', quiet, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', quiet, true)
    window.addEventListener('resize', quiet)
    return () => {
      end()
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onOut)
      document.removeEventListener('pointerdown', quiet, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', quiet, true)
      window.removeEventListener('resize', quiet)
    }
  }, [id])

  // Place it above the element, or below when there's no room above, and
  // keep it inside the window. Runs before paint, so it never shows misplaced.
  useLayoutEffect(() => {
    const node = tipRef.current
    if (!node || !tip) return
    const { rect } = tip
    const { width, height } = node.getBoundingClientRect()
    const below = rect.top - height - GAP < EDGE
    const center = rect.left + rect.width / 2
    const left = Math.max(EDGE, Math.min(center - width / 2, window.innerWidth - width - EDGE))
    node.style.left = `${left}px`
    node.style.top = `${below ? rect.bottom + GAP : rect.top - height - GAP}px`
    node.style.setProperty('--arrow-x', `${Math.max(10, Math.min(center - left, width - 10))}px`)
    node.dataset.place = below ? 'below' : 'above'
  }, [tip])

  if (!tip) return null
  return (
    <div ref={tipRef} id={id} role="tooltip" className="tooltip">
      {tip.text}
    </div>
  )
}
