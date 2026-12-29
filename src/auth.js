import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'

// Tabs of this browser share the login cookie. Each tells the others here when
// it logs in ('signedIn') or out ('signedOut'), so they follow without a reload.
export const AUTH_CHANNEL = 'daloy-auth'

// Who is logged in, in step with the browser's other tabs.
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

  // Goes up when the login changes, so a slower answer about who was logged in
  // before that is ignored
  const round = useRef(0)
  const channel = useRef(null)

  const signedIn = useCallback(({ user }) => {
    round.current++
    setUser(user)
    setNotice(null)
    setStatus('signedIn')
  }, [])

  const signedOut = useCallback((message = null) => {
    round.current++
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

  // Asks the server who is logged in
  const check = useCallback(() => {
    const myRound = ++round.current
    const ifCurrent = (show) => (answer) => {
      if (myRound === round.current) show(answer)
    }
    return api.me().then(ifCurrent(signedIn), ifCurrent(failed))
  }, [signedIn, failed])

  // On first load: is this browser already logged in (has a valid cookie)?
  useEffect(() => {
    check()
  }, [check])

  // Another tab logged in or out. After a login, the server says who it is.
  useEffect(() => {
    const tabs = new BroadcastChannel(AUTH_CHANNEL)
    tabs.onmessage = ({ data }) => {
      if (data === 'signedOut') signedOut()
      if (data === 'signedIn') check()
    }
    channel.current = tabs
    return () => {
      channel.current = null
      tabs.close()
    }
  }, [check, signedOut])

  // This tab logged in: show it here and in the other tabs
  const loggedIn = (answer) => {
    signedIn(answer)
    channel.current?.postMessage('signedIn')
  }

  return {
    status,
    user,
    notice,
    offlineReason,
    retry: () => {
      setStatus('checking')
      return check()
    },
    login: async (email, password, remember = true) => loggedIn(await api.login(email, password, remember)),
    register: async (email, password, name = '') => loggedIn(await api.register(email, password, name)),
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
    resetPassword: async (token, password) => loggedIn(await api.resetPassword(token, password)),
    logout: async () => {
      await api.logout()
      signedOut()
      channel.current?.postMessage('signedOut')
    },
    // The server stopped accepting the session (expired, or logged out elsewhere)
    sessionEnded: () => signedOut('Natapos na ang iyong session. Mag-log in muli.'),
  }
}
