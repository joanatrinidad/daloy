// Test data in the shape GET /api/projects sends and the app keeps

const COLUMNS = [
  ['todo', 'To Do'],
  ['doing', 'In Progress'],
  ['review', 'In Review'],
  ['done', 'Done'],
]

export const OWNER_EMAIL = 'joana@example.com'

const owner = (email, name) => ({ id: null, email, name, role: 'owner', status: 'joined' })

// cards: { [status]: [{ id, title, ...fields }] }
// members: everyone invited, after the owner. role: what the logged-in user is.
export function makeProject({
  id,
  name,
  key,
  icon = 'palm',
  cards = {},
  role = 'owner',
  members = [],
  ownerEmail = OWNER_EMAIL,
  ownerName = 'Joana Trinidad',
}) {
  let n = 0
  const all = {}
  const columns = COLUMNS.map(([status, title]) => ({
    id: status,
    title,
    cardIds: (cards[status] ?? []).map((c) => {
      n++
      all[c.id] = {
        key: `${key}-${n}`,
        description: '',
        type: 'task',
        priority: 'medium',
        assignee: '',
        dueDate: '',
        labels: [],
        ...c,
      }
      return c.id
    }),
  }))
  return { id, name, key, icon, nextNum: n + 1, role, members: [owner(ownerEmail, ownerName), ...members], columns, cards: all }
}

export const midnight = () =>
  makeProject({
    id: 'p-mid',
    name: 'Midnight Plans',
    key: 'MID',
    members: [
      { id: 'm-mika', email: 'mika@example.com', name: 'Mika Santos', role: 'member', status: 'joined' },
      // No name yet: shown as "lea"
      { id: 'm-lea', email: 'lea@example.com', name: '', role: 'member', status: 'pending' },
    ],
    cards: {
      todo: [
        { id: 'c1', title: 'Design the onboarding screens', assignee: OWNER_EMAIL },
        { id: 'c2', title: 'Write release notes' },
      ],
      doing: [{ id: 'c3', title: 'Set up the CI pipeline' }],
    },
  })

export const candy = () =>
  makeProject({ id: 'p-cc', name: 'Candy Club', key: 'CC', icon: 'mango', cards: { todo: [{ id: 'c9', title: 'Order tulip bulbs' }] } })

// A promise you settle yourself, to hold a request open
export function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
