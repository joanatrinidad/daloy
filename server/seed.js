// Fills a brand-new database with the same demo projects the app shows today.

import { createCard, createProject } from './board.js'
import { transaction } from './db.js'

const DEMO = [
  {
    project: { name: 'Midnight Plans', key: 'MID', icon: 'kubo' },
    cards: [
      { status: 'todo', title: 'Design the onboarding screens', type: 'story', priority: 'high', assignee: 'Joana', labels: ['design'] },
      { status: 'todo', title: 'Login button does nothing on Safari', type: 'bug', priority: 'highest', assignee: 'Alex Kim', labels: ['frontend'] },
      { status: 'todo', title: 'Write release notes', type: 'task', priority: 'low', labels: ['docs'] },
      { status: 'doing', title: 'Add drag and drop to the board', type: 'story', priority: 'medium', assignee: 'Joana', labels: ['frontend'] },
      { status: 'doing', title: 'Set up the CI pipeline', type: 'task', priority: 'medium', assignee: 'Mika Reyes' },
      { status: 'review', title: 'Pastel color palette', type: 'task', priority: 'low', assignee: 'Alex Kim', labels: ['design'] },
      { status: 'done', title: 'Set up project', type: 'task', priority: 'medium', assignee: 'Joana' },
    ],
  },
  {
    project: { name: 'Candy Club', key: 'CC', icon: 'mango' },
    cards: [
      { status: 'todo', title: 'Order tulip bulbs', type: 'task', priority: 'medium', assignee: 'Mika Reyes' },
      { status: 'doing', title: 'Plan the spring meetup', type: 'story', priority: 'high', labels: ['events'] },
    ],
  },
]

// Adds the demo data the first time the server runs on a new database file.
//
// user_version is a spare number SQLite keeps inside the file (0 when new).
// Setting it to 1 after seeding means that deleting every project and
// restarting the server won't bring the demo back.
export function seedOnFirstRun(db) {
  if (db.prepare('PRAGMA user_version').get().user_version !== 0) return false
  transaction(db, () => {
    for (const { project, cards } of DEMO) {
      const { id } = createProject(db, project)
      for (const card of cards) createCard(db, id, card)
    }
  })
  db.exec('PRAGMA user_version = 1')
  return true
}
