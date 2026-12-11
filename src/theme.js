import { useEffect, useState } from 'react'

const KEY = 'daloy-theme'
// The theme saved under the app's old name; read once, then moved to KEY
const OLD_KEY = 'kanban-theme'

// Theme-specific copy; colours live in index.css
export const DECOR = {
  // Gabi sa Ilog: night on the river
  dark: {
    tagline: 'mga gawaing dumadaloy',
    empty: 'Wala pang gawain',
    noMatch: 'Walang tugmang gawain',
  },
  // Banig: woven mat
  light: {
    tagline: 'mga gawaing dumadaloy',
    empty: 'Wala pang gawain',
    noMatch: 'Walang tugmang gawain',
  },
}

function initialTheme() {
  try {
    const saved = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* ignore */
  }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function useTheme() {
  const [theme, setTheme] = useState(initialTheme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(KEY, theme)
      localStorage.removeItem(OLD_KEY)
    } catch {
      /* storage unavailable */
    }
  }, [theme])
  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  return [theme, toggle]
}
