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

const UNREACHABLE = "Can't reach the server"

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
  throw new ApiError(res.status >= 500 ? 0 : res.status, res.status >= 500 ? UNREACHABLE : `Request failed (${res.status})`)
}

const at = (id) => encodeURIComponent(id)

// The login cookie is sent with these requests automatically: the browser
// does that for its own address, and Vite passes it on to the server.
export const api = {
  // Each answers { user: { id, email } }; me fails with status 401 when
  // nobody is logged in
  me: () => request('GET', '/me'),
  register: (email, password) => request('POST', '/register', { email, password }),
  login: (email, password) => request('POST', '/login', { email, password }),
  logout: () => request('POST', '/logout'),

  listProjects: () => request('GET', '/projects'),
  createProject: (project) => request('POST', '/projects', project),
  updateProject: (id, patch) => request('PATCH', `/projects/${at(id)}`, patch),
  deleteProject: (id) => request('DELETE', `/projects/${at(id)}`),
  saveColumns: (id, columns) => request('PUT', `/projects/${at(id)}/columns`, { columns }),

  createCard: (projectId, card) => request('POST', `/projects/${at(projectId)}/cards`, card),
  updateCard: (id, patch) => request('PATCH', `/cards/${at(id)}`, patch),
  deleteCard: (id) => request('DELETE', `/cards/${at(id)}`),

  importProjects: (projects) => request('POST', '/import', { projects }),
}
