import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

// Who is logged in.
//
// Returns { status, user, notice, offlineReason, retry, login, register,
//           logout, sessionEnded }
//   status  'checking'  asking the server (on first load)
//           'signedIn'  user is { id, email }
//           'signedOut' show the login screen; notice may say why
//           'offline'   the server couldn't be reached; offlineReason says why
//
// login and register resolve once logged in, or throw an ApiError whose
// message the login form shows. logout throws if the server couldn't end the
// session, so the app can say so instead of pretending.
export function useAuth() {
  const [status, setStatus] = useState('checking')
  const [user, setUser] = useState(null)
  const [notice, setNotice] = useState(null)
  const [offlineReason, setOfflineReason] = useState(null)

  const signedIn = useCallback(({ user }) => {
    setUser(user)
    setNotice(null)
    setStatus('signedIn')
  }, [])

  const signedOut = useCallback((message = null) => {
    setUser(null)
    setNotice(message)
    setStatus('signedOut')
  }, [])

  // 401 just means nobody is logged in; anything else is a real problem
  const failed = useCallback(
    (err) => {
      if (err.status === 401) return signedOut()
      setOfflineReason(err.message)
      setStatus('offline')
    },
    [signedOut],
  )

  // On first load: is this browser already logged in (has a valid cookie)?
  useEffect(() => {
    api.me().then(signedIn, failed)
  }, [signedIn, failed])

  return {
    status,
    user,
    notice,
    offlineReason,
    retry: () => {
      setStatus('checking')
      return api.me().then(signedIn, failed)
    },
    login: async (email, password) => signedIn(await api.login(email, password)),
    register: async (email, password) => signedIn(await api.register(email, password)),
    logout: async () => {
      await api.logout()
      signedOut()
    },
    // The server stopped accepting the session (expired, or logged out elsewhere)
    sessionEnded: () => signedOut('Your session has ended. Please log in again.'),
  }
}
