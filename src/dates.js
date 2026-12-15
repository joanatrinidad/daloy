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
