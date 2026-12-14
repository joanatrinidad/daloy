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
const notLoggedIn = () => new ApiError(401, 'Please log in')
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
    await user.click(screen.getByRole('button', { name: 'Log in' }))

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
    await userEvent.setup().click(screen.getByRole('button', { name: 'Log out joana@example.com' }))
    expect(await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
    expect(api.logout).toHaveBeenCalledOnce()
    expect(screen.queryByText('Design the onboarding screens')).toBeNull()
  })

  it('says so and stays on the board when logging out fails', async () => {
    api.logout.mockRejectedValue(new ApiError(0, "Can't reach the server"))
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Log out joana@example.com' }))
    expect((await screen.findByRole('alert')).textContent).toMatch("Couldn't log out: Can't reach the server")
    expect(screen.getByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })

  it('sends you to log in again when the session ends while working', async () => {
    api.deleteCard.mockRejectedValue(notLoggedIn())
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete MID-2' }))
    await user.click(screen.getByRole('button', { name: 'Confirm delete MID-2' }))

    expect((await screen.findByRole('status')).textContent).toBe('Your session has ended. Please log in again.')
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
  })

  it('loads the next account fresh after switching accounts', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Log out joana@example.com' }))
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })

    api.login.mockResolvedValue({ user: { id: 'u2', email: 'mika@example.com' } })
    api.listProjects.mockResolvedValue([])
    await user.type(screen.getByLabelText('Email'), 'mika@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'mika password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('heading', { name: 'Wala pang proyekto' })).toBeTruthy()
    expect(screen.queryByText('Midnight Plans')).toBeNull()
    expect(api.listProjects).toHaveBeenCalledTimes(2)
  })

  it("shows the offline screen when the server can't be reached, and checks again on retry", async () => {
    api.me.mockRejectedValueOnce(new ApiError(0, "Can't reach the server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Can't reach the server" })
    await userEvent.setup().click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })
})

describe('when logged in', () => {
  it('shows the loading screen, then the board from the server', async () => {
    const list = deferred()
    api.listProjects.mockReturnValue(list.promise)
    render(<App />)
    await waitFor(() => expect(api.listProjects).toHaveBeenCalled())
    expect(screen.getByRole('status').textContent).toMatch('Loading your projects')
    expect(newIssueButton().disabled).toBe(true)

    await act(async () => list.resolve([midnight(), candy()]))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Midnight Plans')
    expect(screen.getByText('Design the onboarding screens')).toBeTruthy()
    expect(newIssueButton().disabled).toBe(false)
  })

  it('shows the offline screen with the new-issue button off, and loads after trying again', async () => {
    api.listProjects.mockRejectedValueOnce(new ApiError(0, "Can't reach the server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Can't reach the server" })
    expect(newIssueButton().disabled).toBe(true)

    await userEvent.setup().click(screen.getByRole('button', { name: /try again/i }))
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

    await user.click(screen.getByRole('button', { name: 'Delete MID-2' }))
    await user.click(screen.getByRole('button', { name: 'Confirm delete MID-2' }))
    // Gone at once, before the server answers
    expect(screen.queryByText('Write release notes')).toBeNull()

    await act(async () => deleting.reject(new ApiError(404, 'Card not found')))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch("Couldn't save your change: Card not found")
    // Reloaded from the server, so the card is back
    expect(screen.getByText('Write release notes')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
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
    const banner = await screen.findByRole('region', { name: 'Board saved in this browser' })
    expect(banner.textContent).toMatch('1 project, 1 card')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Copy to my account' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull())
    expect(api.importProjects).toHaveBeenCalledWith([candy()])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Candy Club')
  })

  it('hides the offer when declined', async () => {
    render(<App />)
    await screen.findByRole('region', { name: 'Board saved in this browser' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'No, thanks' }))
    expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull()
    expect(localStorage.getItem(MOVED_KEY)).not.toBeNull()
  })

  it('does not offer it before logging in', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull()
  })

  it('does not offer it while the server is unreachable', async () => {
    api.listProjects.mockRejectedValue(new ApiError(0, "Can't reach the server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Can't reach the server" })
    expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull()
  })
})
