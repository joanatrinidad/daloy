// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../api'
import { AUTH_CHANNEL, useAuth } from '../auth'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    api: {
      me: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
    },
  }
})

const JOANA = { id: 'u1', email: 'joana@example.com' }
const notLoggedIn = () => new ApiError(401, 'Mag-log in muna')

beforeEach(() => {
  // Start every server call from its default again, so what one test sets up
  // doesn't leak into the next
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(null)
  api.me.mockResolvedValue({ user: JOANA })
  api.logout.mockResolvedValue(null)
})

// Closes each test's tabs, so they don't hear the next test's logins
afterEach(cleanup)

async function setup() {
  const hook = renderHook(() => useAuth())
  await waitFor(() => expect(hook.result.current.status).not.toBe('checking'))
  return () => hook.result.current
}

describe('useAuth', () => {
  it('asks the server who is logged in, and is signed in when the cookie is still good', async () => {
    const hook = renderHook(() => useAuth())
    expect(hook.result.current.status).toBe('checking')
    await waitFor(() => expect(hook.result.current.status).toBe('signedIn'))
    expect(hook.result.current.user).toEqual(JOANA)
  })

  it('is signed out, without a notice, when nobody is logged in', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    const auth = await setup()
    expect(auth()).toMatchObject({ status: 'signedOut', user: null, notice: null })
  })

  it('is offline when the server can not be reached, and retry asks again', async () => {
    api.me.mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    const auth = await setup()
    expect(auth()).toMatchObject({ status: 'offline', offlineReason: "Hindi maabot ang server" })

    await act(() => auth().retry())
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('logs in, and passes on the reason when it fails', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    const auth = await setup()

    api.login.mockRejectedValueOnce(new ApiError(401, 'Mali ang email o password'))
    await expect(act(() => auth().login('joana@example.com', 'wrong'))).rejects.toThrow('Mali ang email o password')
    expect(auth().status).toBe('signedOut')

    api.login.mockResolvedValueOnce({ user: JOANA })
    await act(() => auth().login('joana@example.com', 'correct horse'))
    expect(api.login).toHaveBeenLastCalledWith('joana@example.com', 'correct horse', true)
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })

    api.login.mockResolvedValueOnce({ user: JOANA })
    await act(() => auth().login('joana@example.com', 'correct horse', false))
    expect(api.login).toHaveBeenLastCalledWith('joana@example.com', 'correct horse', false)
  })

  it('makes an account and is signed in with it', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.register.mockResolvedValue({ user: JOANA })
    const auth = await setup()
    await act(() => auth().register('joana@example.com', 'correct horse', 'Joana'))
    expect(api.register).toHaveBeenCalledWith('joana@example.com', 'correct horse', 'Joana')
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('asks for a reset email, staying signed out', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    const auth = await setup()
    await act(() => auth().forgotPassword('joana@example.com'))
    expect(api.forgotPassword).toHaveBeenCalledWith('joana@example.com')
    expect(auth().status).toBe('signedOut')
  })

  it('passes on why asking for a reset email failed', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.forgotPassword.mockRejectedValue(new ApiError(429, 'Masyadong maraming hiningi na reset email.'))
    const auth = await setup()
    await expect(act(() => auth().forgotPassword('joana@example.com'))).rejects.toThrow('Masyadong maraming hiningi na reset email.')
  })

  it('sets a new password from a reset link and is signed in, without the old notice', async () => {
    const auth = await setup()
    act(() => auth().sessionEnded())
    api.resetPassword.mockResolvedValue({ user: JOANA })
    await act(() => auth().resetPassword('token-from-link', 'new password'))
    expect(api.resetPassword).toHaveBeenCalledWith('token-from-link', 'new password')
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA, notice: null })
  })

  it('stays signed out when the reset link no longer works', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.resetPassword.mockRejectedValue(new ApiError(400, "Hindi na gumagana ang reset link na ito. Humingi ng bago."))
    const auth = await setup()
    await expect(act(() => auth().resetPassword('old-token', 'new password'))).rejects.toThrow('Hindi na gumagana')
    expect(auth().status).toBe('signedOut')
  })

  it('logs out', async () => {
    const auth = await setup()
    await act(() => auth().logout())
    expect(api.logout).toHaveBeenCalledOnce()
    expect(auth()).toMatchObject({ status: 'signedOut', user: null, notice: null })
  })

  it('stays signed in when the server could not log out', async () => {
    api.logout.mockRejectedValue(new ApiError(0, "Hindi maabot ang server"))
    const auth = await setup()
    await expect(act(() => auth().logout())).rejects.toThrow("Hindi maabot ang server")
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('says why when the session ended, until the next login', async () => {
    const auth = await setup()
    act(() => auth().sessionEnded())
    expect(auth()).toMatchObject({
      status: 'signedOut',
      user: null,
      notice: 'Natapos na ang iyong session. Mag-log in muli.',
    })

    api.login.mockResolvedValue({ user: JOANA })
    await act(() => auth().login('joana@example.com', 'correct horse'))
    expect(auth().notice).toBeNull()
  })
})

// Each setup() is one tab
describe('useAuth in several tabs', () => {
  const ANA = { id: 'u2', email: 'ana@example.com' }

  it('logs out the other tabs too', async () => {
    const one = await setup()
    const two = await setup()
    await act(() => one().logout())
    await waitFor(() => expect(two()).toMatchObject({ status: 'signedOut', user: null, notice: null }))
    expect(api.logout).toHaveBeenCalledOnce()
  })

  it('leaves the other tabs signed in when logging out failed', async () => {
    api.logout.mockRejectedValue(new ApiError(0, 'Hindi maabot ang server'))
    const heard = vi.fn()
    const listener = new BroadcastChannel(AUTH_CHANNEL)
    listener.onmessage = heard
    const one = await setup()
    const two = await setup()
    await expect(act(() => one().logout())).rejects.toThrow('Hindi maabot')
    await act(() => new Promise((done) => setTimeout(done, 50)))
    listener.close()
    expect(heard).not.toHaveBeenCalled()
    expect(two().status).toBe('signedIn')
  })

  it.each([
    ['login', ['joana@example.com', 'correct horse']],
    ['register', ['joana@example.com', 'correct horse']],
    ['resetPassword', ['token-from-link', 'new password']],
  ])('signs in the other tabs after %s', async (name, args) => {
    api.me.mockRejectedValue(notLoggedIn())
    const one = await setup()
    const two = await setup()
    api[name].mockResolvedValue({ user: JOANA })
    api.me.mockResolvedValue({ user: JOANA })
    await act(() => one()[name](...args))
    await waitFor(() => expect(two()).toMatchObject({ status: 'signedIn', user: JOANA }))
  })

  it('switches the other tabs to the account that logged in', async () => {
    const one = await setup()
    const two = await setup()
    await act(() => one().logout())
    api.login.mockResolvedValue({ user: ANA })
    api.me.mockResolvedValue({ user: ANA })
    await act(() => one().login('ana@example.com', 'correct horse'))
    await waitFor(() => expect(two().user).toEqual(ANA))
  })

  it('ignores a late answer about a login that has since ended', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    const one = await setup()
    const two = await setup()
    let answer
    api.me.mockReset().mockReturnValue(new Promise((resolve) => (answer = resolve)))
    api.login.mockResolvedValue({ user: JOANA })
    await act(() => one().login('joana@example.com', 'correct horse'))
    await waitFor(() => expect(api.me).toHaveBeenCalledOnce())
    await act(() => one().logout())
    // Time for the logout to reach the other tab
    await act(() => new Promise((done) => setTimeout(done, 50)))
    await act(async () => answer({ user: JOANA }))
    expect(two().status).toBe('signedOut')
  })
})
