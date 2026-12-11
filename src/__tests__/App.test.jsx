// @vitest-environment jsdom
// The whole app with the server mocked: what someone sees while the board
// loads, when the server is off, after a failed save, and with a board saved
// in the browser.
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

const newIssueButton = () => screen.getByRole('button', { name: 'Bagong gawain' })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  api.listProjects.mockResolvedValue([midnight(), candy()])
})

afterEach(cleanup)

it('shows the loading screen, then the board from the server', async () => {
  const list = deferred()
  api.listProjects.mockReturnValue(list.promise)
  render(<App />)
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

it('shows the empty state when the server has no projects', async () => {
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

describe('with a board saved in this browser', () => {
  beforeEach(() => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify({ activeId: 'p-cc', projects: [candy()] }))
  })

  it('offers to copy it once the board has loaded, and copies it', async () => {
    api.importProjects.mockResolvedValue([candy()])
    render(<App />)
    const banner = await screen.findByRole('region', { name: 'Board saved in this browser' })
    expect(banner.textContent).toMatch('1 project, 1 card')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Copy to server' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull())
    expect(api.importProjects).toHaveBeenCalledWith([candy()])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Candy Club')
  })

  it('hides the offer when keeping the server board', async () => {
    render(<App />)
    await screen.findByRole('region', { name: 'Board saved in this browser' })
    await userEvent.setup().click(screen.getByRole('button', { name: "Keep the server's" }))
    expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull()
    expect(localStorage.getItem(MOVED_KEY)).not.toBeNull()
  })

  it('does not offer it while the server is unreachable', async () => {
    api.listProjects.mockRejectedValue(new ApiError(0, "Can't reach the server"))
    render(<App />)
    await screen.findByRole('heading', { name: "Can't reach the server" })
    expect(screen.queryByRole('region', { name: 'Board saved in this browser' })).toBeNull()
  })
})
