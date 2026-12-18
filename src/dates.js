// Due dates are stored as local 'YYYY-MM-DD' strings ('' = no due date)

const pad = (n) => String(n).padStart(2, '0')

export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function parseISO(str) {
  const [y, m, d] = str.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const todayISO = () => toISO(new Date())

// Dates are shown in Filipino: "Disyembre", "Huwebes"
export const LOCALE = 'fil-PH'

// "Dis 10", or "Dis 10, 2027" when it isn't this year
export function formatDue(str, long = false) {
  const d = parseISO(str)
  const opts = { month: 'short', day: 'numeric' }
  if (long || d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString(LOCALE, opts)
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

// When something was written, from an ISO date: "ngayon lang",
// "5 minuto ang nakalipas", "3 oras ang nakalipas", "kahapon", then the
// date and time: "Dis 10, 3:05 PM" ("Dis 10, 2025, 3:05 PM" in another year)
export function formatWhen(iso, now = new Date()) {
  const d = new Date(iso)
  const ago = now - d
  if (ago < MINUTE) return 'ngayon lang'
  const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })
  if (ago < HOUR) return relative.format(-Math.floor(ago / MINUTE), 'minute')
  if (toISO(d) === toISO(now)) return relative.format(-Math.floor(ago / HOUR), 'hour')
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (toISO(d) === toISO(yesterday)) return relative.format(-1, 'day')
  const opts = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
  return d.toLocaleString(LOCALE, opts)
}

// The full date and time, for a tooltip: "Disyembre 18, 2026 nang 3:50 PM"
export const formatFullTime = (iso) => new Date(iso).toLocaleString(LOCALE, { dateStyle: 'long', timeStyle: 'short' })

// 'overdue' | 'today' | 'soon' (within 2 days) | ''
export function dueState(str) {
  if (!str) return ''
  const today = todayISO()
  if (str < today) return 'overdue'
  if (str === today) return 'today'
  const soon = new Date()
  soon.setDate(soon.getDate() + 2)
  return str <= toISO(soon) ? 'soon' : ''
}
