// Shared by the React app and the server (server/), so keep this file free of
// React and browser-only code.

export const STATUSES = [
  { id: 'todo', title: 'To Do' },
  { id: 'doing', title: 'In Progress' },
  { id: 'review', title: 'In Review' },
  { id: 'done', title: 'Done' },
]
export const TYPES = ['task', 'story', 'bug']
export const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest']

// The longest comment on a card, in characters
export const MAX_COMMENT_LENGTH = 5000

// Profile photos: the browser cuts them to a PHOTO_SIZE-pixel square before
// uploading, which keeps them well under MAX_PHOTO_BYTES
export const PHOTO_SIZE = 256
export const MAX_PHOTO_BYTES = 300 * 1024

// Good enough to catch typos like "joana@" or "joana gmail.com"; whether the
// address really exists only the emailed link can tell
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
