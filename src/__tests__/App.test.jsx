// @vitest-environment jsdom
// The whole app with the server mocked: logging in and out, what someone sees
// while the board loads, when the server is off, after a failed save, and
// with a board saved in the browser.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, api } from '../api'
import { MOVED_KEY } from '../store'
import { candy, deferred, midnight } from './fixtures'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal()
  const fn = () => vi.fn().mockResolvedValue(null)
  return {
    ...actual,
    api: {
      me: fn(),
      login: fn(),
      register: fn(),
      logout: fn(),
      forgotPassword: fn(),
      resetPassword: fn(),
      listProjects: fn(),
      createProject: fn(),
      updateProject: fn(),
      deleteProject: fn(),
      saveColumns: fn(),
      createCard: fn(),
      updateCard: fn(),
      deleteCard: fn(),
      importProjects: fn(),
    },
  }
})

const JOANA = { id: 'u1', email: 'joana@example.com' }
const notLoggedIn = () => new ApiError(401, 'Mag-log in muna')
const newIssueButton = () => screen.getByRole('button', { name: 'Bagong gawain' })

beforeEach(() => {
  // Start every server call from its default again, so what one test sets up
  // (like a failing logout) doesn't leak into the next
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(null)
  localStorage.clear()
  api.me.mockResolvedValue({ user: JOANA })
  api.listProjects.mockResolvedValue([midnight(), candy()])
})

afterEach(cleanup)

describe('logging in and out', () => {
  it('shows the login screen when nobody is logged in, and the board after logging in', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.login.mockResolvedValue({ user: JOANA })
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    expect(api.listProjects).not.toHaveBeenCalled()

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Email'), 'joana@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
    expect(screen.getByText('joana@example.com')).toBeTruthy()
  })

  it('goes straight to the board when the browser is still logged in', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
    expect(api.login).not.toHaveBeenCalled()
  })

  it('logs out back to the login screen', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Mag-log out (joana@example.com)' }))
    expect(await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
    expect(api.logout).toHaveBeenCalledOnce()
    expect(screen.queryByText('Design the onboarding screens')).toBeNull()
  })

  it('says so and stays on the board when logging out fails', async () => {
    api.logout.mockRejectedValue(new ApiError(0, "Hindi maabot ang server"))
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Mag-log out (joana@example.com)' }))
    expect((await screen.findByRole('alert')).textContent).toMatch('Hindi maka-log out: Hindi maabot ang server')
    expect(screen.getByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })

  it('sends you to log in again when the session ends while working', async () => {
    api.deleteCard.mockRejectedValue(notLoggedIn())
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Burahin ang MID-2' }))
    await user.click(screen.getByRole('button', { name: 'Kumpirmahing burahin ang MID-2' }))

    expect((await screen.findByRole('status')).textContent).toBe('Natapos na ang iyong session. Mag-log in muli.')
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
  })

  it('loads the next account fresh after switching accounts', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mag-log out (joana@example.com)' }))
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })

    api.login.mockResolvedValue({ user: { id: 'u2', email: 'mika@example.com' } })
    api.listProjects.mockResolvedValue([])
    await user.type(screen.getByLabelText('Email'), 'mika@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'mika password')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    expect(await screen.findByRole('heading', { name: 'Wala pang proyekto' })).toBeTruthy()
    expect(screen.queryByText('Midnight Plans')).toBeNull()
    expect(api.listProjects).toHaveBeenCalledTimes(2)
  })

  it("shows the offline screen when the server can't be reached, and checks again on retry", async () => {
    api.me.mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Hindi maabot ang server" })
    await userEvent.setup().click(screen.getByRole('button', { name: /subukang muli/i }))
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })
})

describe('forgot password', () => {
  const TOKEN = 'a'.repeat(43)
  const openResetLink = () => window.history.replaceState(null, '', `/#reset=${TOKEN}`)

  afterEach(() => window.history.replaceState(null, '', '/'))

  it('sends a reset link from the login screen', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Nakalimutan ang password?' }))
    await user.type(screen.getByLabelText('Email'), 'joana@example.com')
    await user.click(screen.getByRole('button', { name: 'Ipadala ang reset link' }))
    expect((await screen.findByRole('status')).textContent).toMatch('Kung may account na gumagamit ng joana@example.com')
    expect(api.forgotPassword).toHaveBeenCalledWith('joana@example.com')
  })

  it('opened from the link: asks for a new password, then shows the board', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.resetPassword.mockResolvedValue({ user: JOANA })
    openResetLink()
    render(<App />)
    await screen.findByRole('heading', { name: 'Bagong password' })
    // The token is taken out of the address bar
    expect(window.location.hash).toBe('')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/^Bagong password/, { selector: 'input' }), 'brand new password')
    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
    expect(api.resetPassword).toHaveBeenCalledWith(TOKEN, 'brand new password')
  })

  it('opened from the link while still logged in: asks for the new password first', async () => {
    openResetLink()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Bagong password' })).toBeTruthy()
    expect(api.listProjects).not.toHaveBeenCalled()
  })

  it('opened from a used link: says so, and goes to ask for a new one', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.resetPassword.mockRejectedValue(new ApiError(400, "Hindi na gumagana ang reset link na ito. Humingi ng bago."))
    openResetLink()
    render(<App />)
    await screen.findByRole('heading', { name: 'Bagong password' })

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/^Bagong password/, { selector: 'input' }), 'brand new password')
    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    expect((await screen.findByRole('alert')).textContent).toMatch('Hindi na gumagana')

    await user.click(screen.getByRole('button', { name: 'Humingi ng bago' }))
    expect(screen.getByRole('heading', { name: 'Nakalimutan ang password?' })).toBeTruthy()
  })

  it('notices the link pasted into a tab that already shows Daloy', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    // Only the part after the # changes, so the page doesn't reload
    act(() => {
      openResetLink()
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(await screen.findByRole('heading', { name: 'Bagong password' })).toBeTruthy()
    expect(window.location.hash).toBe('')
  })

  it('ignores an address without a reset token', async () => {
    window.history.replaceState(null, '', '/#something-else')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })
})

describe('when logged in', () => {
  it('shows the loading screen, then the board from the server', async () => {
    const list = deferred()
    api.listProjects.mockReturnValue(list.promise)
    render(<App />)
    await waitFor(() => expect(api.listProjects).toHaveBeenCalled())
    expect(screen.getByRole('status').textContent).toMatch('Nilo-load ang iyong mga proyekto')
    expect(newIssueButton().disabled).toBe(true)

    await act(async () => list.resolve([midnight(), candy()]))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Midnight Plans')
    expect(screen.getByText('Design the onboarding screens')).toBeTruthy()
    expect(newIssueButton().disabled).toBe(false)
  })

  it('shows the offline screen with the new-issue button off, and loads after trying again', async () => {
    api.listProjects.mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Hindi maabot ang server" })
    expect(newIssueButton().disabled).toBe(true)

    await userEvent.setup().click(screen.getByRole('button', { name: /subukang muli/i }))
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })

  it('shows the empty state for an account with no projects', async () => {
    api.listProjects.mockResolvedValue([])
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Wala pang proyekto' })).toBeTruthy()
  })

  it('shows why a save failed until dismissed', async () => {
    const deleting = deferred()
    api.deleteCard.mockReturnValue(deleting.promise)
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Burahin ang MID-2' }))
    await user.click(screen.getByRole('button', { name: 'Kumpirmahing burahin ang MID-2' }))
    // Gone at once, before the server answers
    expect(screen.queryByText('Write release notes')).toBeNull()

    await act(async () => deleting.reject(new ApiError(404, 'Hindi nahanap ang card')))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch('Hindi na-save ang iyong pagbabago: Hindi nahanap ang card')
    // Reloaded from the server, so the card is back
    expect(screen.getByText('Write release notes')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Isara' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('with a board saved in this browser', () => {
  beforeEach(() => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify({ activeId: 'p-cc', projects: [candy()] }))
  })

  it('offers to copy it once the board has loaded, and copies it', async () => {
    api.importProjects.mockResolvedValue([{ ...candy(), id: 'p-copy' }])
    render(<App />)
    const banner = await screen.findByRole('region', { name: 'Board na naka-save sa browser na ito' })
    expect(banner.textContent).toMatch('1 proyekto, 1 card')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Kopyahin sa aking account' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Board na naka-save sa browser na ito' })).toBeNull())
    expect(api.importProjects).toHaveBeenCalledWith([candy()])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Candy Club')
  })

  it('hides the offer when declined', async () => {
    render(<App />)
    await screen.findByRole('region', { name: 'Board na naka-save sa browser na ito' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Huwag na, salamat' }))
    expect(screen.queryByRole('region', { name: 'Board na naka-save sa browser na ito' })).toBeNull()
    expect(localStorage.getItem(MOVED_KEY)).not.toBeNull()
  })

  it('does not offer it before logging in', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    expect(screen.queryByRole('region', { name: 'Board na naka-save sa browser na ito' })).toBeNull()
  })

  it('does not offer it while the server is unreachable', async () => {
    api.listProjects.mockRejectedValue(new ApiError(0, "Hindi maabot ang server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Hindi maabot ang server" })
    expect(screen.queryByRole('region', { name: 'Board na naka-save sa browser na ito' })).toBeNull()
  })
})
