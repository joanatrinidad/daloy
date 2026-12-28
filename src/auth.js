import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

// Who is logged in.
//
// Returns { status, user, notice, offlineReason, retry, login, register,
//           forgotPassword, resetPassword, updateName, updatePhoto, logout,
//           sessionEnded }
//   status  'checking'  asking the server (on first load)
//           'signedIn'  user is { id, email, name, photo, previousPhoto }
//           'signedOut' show the login screen; notice may say why
//           'offline'   the server couldn't be reached; offlineReason says why
//
// login, register and resetPassword resolve once logged in, or throw an
// ApiError whose message the form shows. forgotPassword resolves once the
// server has taken the request. logout throws if the server couldn't end the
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
    login: async (email, password, remember = true) => signedIn(await api.login(email, password, remember)),
    register: async (email, password, name = '') => signedIn(await api.register(email, password, name)),
    // Changes the name others see; throws an ApiError the form shows
    updateName: async (name) => setUser((await api.updateMe(name)).user),
    // Sets the profile photo: a data: URL uploads a new one, user.previousPhoto
    // goes back to that one, '' goes back to the initials icon (the photo is
    // kept as the previous one), and null deletes the photo
    updatePhoto: async (photo) => {
      const save = () => {
        if (photo === null) return api.removePhoto()
        if (photo === '') return api.hidePhoto()
        return photo === user.previousPhoto ? api.restorePhoto() : api.uploadPhoto(photo)
      }
      setUser((await save()).user)
    },
    forgotPassword: (email) => api.forgotPassword(email),
    resetPassword: async (token, password) => signedIn(await api.resetPassword(token, password)),
    logout: async () => {
      await api.logout()
      signedOut()
    },
    // The server stopped accepting the session (expired, or logged out elsewhere)
    sessionEnded: () => signedOut('Natapos na ang iyong session. Mag-log in muli.'),
  }
}
