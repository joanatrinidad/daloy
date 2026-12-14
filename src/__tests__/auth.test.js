// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../api'
import { useAuth } from '../auth'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, api: { me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn() } }
})

const JOANA = { id: 'u1', email: 'joana@example.com' }
const notLoggedIn = () => new ApiError(401, 'Please log in')

beforeEach(() => {
  // Start every server call from its default again, so what one test sets up
  // doesn't leak into the next
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(null)
  api.me.mockResolvedValue({ user: JOANA })
  api.logout.mockResolvedValue(null)
})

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
    api.me.mockRejectedValueOnce(new ApiError(0, "Can't reach the server"))
    const auth = await setup()
    expect(auth()).toMatchObject({ status: 'offline', offlineReason: "Can't reach the server" })

    await act(() => auth().retry())
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('logs in, and passes on the reason when it fails', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    const auth = await setup()

    api.login.mockRejectedValueOnce(new ApiError(401, 'Wrong email or password'))
    await expect(act(() => auth().login('joana@example.com', 'wrong'))).rejects.toThrow('Wrong email or password')
    expect(auth().status).toBe('signedOut')

    api.login.mockResolvedValueOnce({ user: JOANA })
    await act(() => auth().login('joana@example.com', 'correct horse'))
    expect(api.login).toHaveBeenLastCalledWith('joana@example.com', 'correct horse')
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('makes an account and is signed in with it', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.register.mockResolvedValue({ user: JOANA })
    const auth = await setup()
    await act(() => auth().register('joana@example.com', 'correct horse'))
    expect(api.register).toHaveBeenCalledWith('joana@example.com', 'correct horse')
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('logs out', async () => {
    const auth = await setup()
    await act(() => auth().logout())
    expect(api.logout).toHaveBeenCalledOnce()
    expect(auth()).toMatchObject({ status: 'signedOut', user: null, notice: null })
  })

  it('stays signed in when the server could not log out', async () => {
    api.logout.mockRejectedValue(new ApiError(0, "Can't reach the server"))
    const auth = await setup()
    await expect(act(() => auth().logout())).rejects.toThrow("Can't reach the server")
    expect(auth()).toMatchObject({ status: 'signedIn', user: JOANA })
  })

  it('says why when the session ended, until the next login', async () => {
    const auth = await setup()
    act(() => auth().sessionEnded())
    expect(auth()).toMatchObject({
      status: 'signedOut',
      user: null,
      notice: 'Your session has ended. Please log in again.',
    })

    api.login.mockResolvedValue({ user: JOANA })
    await act(() => auth().login('joana@example.com', 'correct horse'))
    expect(auth().notice).toBeNull()
  })
})
