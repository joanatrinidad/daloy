// Every call the app makes to the server. Each function returns a Promise
// with the server's JSON answer, or throws an ApiError.
//
// The paths start with /api. While developing, Vite passes those requests on
// to the server on port 3001 (see "proxy" in vite.config.js).

export class ApiError extends Error {
  // status is the HTTP status, or 0 when the server couldn't be reached
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const UNREACHABLE = 'Hindi maabot ang server'

async function request(method, path, body) {
  let res
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, UNREACHABLE)
  }

  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (res.ok) return data
  // Our server always explains errors as { error }. A 5xx without that came
  // from Vite's proxy: the server isn't running.
  if (data?.error) throw new ApiError(res.status, data.error)
  throw new ApiError(res.status >= 500 ? 0 : res.status, res.status >= 500 ? UNREACHABLE : `Hindi natuloy ang request (${res.status})`)
}

const at = (id) => encodeURIComponent(id)

// The login cookie is sent with these requests automatically: the browser
// does that for its own address, and Vite passes it on to the server.
export const api = {
  // Each answers { user: { id, email } }; me fails with status 401 when
  // nobody is logged in
  me: () => request('GET', '/me'),
  // name: optional, shown to others instead of the email
  register: (email, password, name = '') => request('POST', '/register', { email, password, name }),
  // Changes the logged-in user's name; answers { user }
  updateMe: (name) => request('PATCH', '/me', { name }),
  // Sets the profile photo (a data: URL, see photo.js) or removes it; each
  // answers { user }, whose photo is the URL to show it from ('' for none)
  uploadPhoto: (photo) => request('PUT', '/me/photo', { photo }),
  removePhoto: () => request('DELETE', '/me/photo'),
  // Goes back to the previous photo (user.previousPhoto); answers { user }
  restorePhoto: () => request('POST', '/me/photo/restore'),
  // Back to the initials icon, keeping the photo as the previous one; answers { user }
  hidePhoto: () => request('POST', '/me/photo/hide'),
  // remember: false ends the login when the browser closes
  login: (email, password, remember = true) => request('POST', '/login', { email, password, remember }),
  logout: () => request('POST', '/logout'),
  // Emails a reset link if an account uses this email; answers null either way
  forgotPassword: (email) => request('POST', '/forgot-password', { email }),
  // token comes from the emailed link; answers { user } and logs in
  resetPassword: (token, password) => request('POST', '/reset-password', { token, password }),

  listProjects: () => request('GET', '/projects'),
  createProject: (project) => request('POST', '/projects', project),
  updateProject: (id, patch) => request('PATCH', `/projects/${at(id)}`, patch),
  deleteProject: (id) => request('DELETE', `/projects/${at(id)}`),
  saveColumns: (id, columns) => request('PUT', `/projects/${at(id)}/columns`, { columns }),

  createCard: (projectId, card) => request('POST', `/projects/${at(projectId)}/cards`, card),
  updateCard: (id, patch) => request('PATCH', `/cards/${at(id)}`, patch),
  deleteCard: (id) => request('DELETE', `/cards/${at(id)}`),

  // A card's comments, oldest first. Each is
  // { id, cardId, body, createdAt, editedAt, author: { email, name } }.
  // addComment and editComment answer with the comment.
  listComments: (cardId) => request('GET', `/cards/${at(cardId)}/comments`),
  addComment: (cardId, body) => request('POST', `/cards/${at(cardId)}/comments`, { body }),
  // Only the author may change a comment; the author or the project's owner
  // may delete it
  editComment: (id, body) => request('PATCH', `/comments/${at(id)}`, { body }),
  deleteComment: (id) => request('DELETE', `/comments/${at(id)}`),

  importProjects: (projects) => request('POST', '/import', { projects }),

  // Project members (owner only, except leaving). inviteMember and
  // renameMember answer with the project, members included.
  inviteMember: (projectId, email, name = '') => request('POST', `/projects/${at(projectId)}/members`, { email, name }),
  // Only for someone who hasn't joined yet
  renameMember: (projectId, memberId, name) => request('PATCH', `/projects/${at(projectId)}/members/${at(memberId)}`, { name }),
  resendInvite: (projectId, memberId) => request('POST', `/projects/${at(projectId)}/members/${at(memberId)}/resend`),
  removeMember: (projectId, memberId) => request('DELETE', `/projects/${at(projectId)}/members/${at(memberId)}`),
  // token comes from the emailed invite link. checkInvite needs no login and
  // answers { email, projectName, invitedBy }; acceptInvite answers { projectId }
  checkInvite: (token) => request('POST', '/invites/check', { token }),
  acceptInvite: (token) => request('POST', '/invites/accept', { token }),
}
