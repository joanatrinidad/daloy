// @vitest-environment jsdom
// The whole app with the server mocked: logging in and out, what someone sees
// while the board loads, when the server is off, after a failed save, and
// with a board saved in the browser.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, api } from '../api'
import { preparePhoto } from '../photo'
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
      updateMe: fn(),
      uploadPhoto: fn(),
      removePhoto: fn(),
      restorePhoto: fn(),
      hidePhoto: fn(),
      inviteMember: fn(),
      renameMember: fn(),
      resendInvite: fn(),
      removeMember: fn(),
      checkInvite: fn(),
      acceptInvite: fn(),
      listComments: fn(),
      addComment: fn(),
      editComment: fn(),
      deleteComment: fn(),
    },
  }
})

// jsdom can't draw pictures, so shrinking a chosen photo is pretended
vi.mock('../photo', async (importOriginal) => ({ ...(await importOriginal()), preparePhoto: vi.fn() }))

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
  api.listComments.mockResolvedValue([])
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

describe('the browser tab title', () => {
  it('follows the login screens, then the open project, then logging out', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.login.mockResolvedValue({ user: JOANA })
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    expect(document.title).toBe('Mag-log in · Daloy')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    expect(document.title).toBe('Gumawa ng account · Daloy')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    await user.click(screen.getByRole('button', { name: 'Nakalimutan ang password?' }))
    expect(document.title).toBe('Nakalimutan ang password · Daloy')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    await user.type(screen.getByLabelText('Email'), 'joana@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    expect(document.title).toBe('Midnight Plans · Daloy')

    await user.click(screen.getByRole('button', { name: 'Mag-log out (joana@example.com)' }))
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    expect(document.title).toBe('Mag-log in · Daloy')
  })

  it('says Mga Proyekto when there is no project yet', async () => {
    api.listProjects.mockResolvedValue([])
    render(<App />)
    await screen.findByRole('heading', { name: 'Wala pang proyekto' })
    expect(document.title).toBe('Mga Proyekto · Daloy')
  })

  it('says so when choosing a new password', async () => {
    window.history.replaceState(null, '', `/#reset=${'a'.repeat(43)}`)
    render(<App />)
    await screen.findByRole('heading', { name: 'Bagong password' })
    expect(document.title).toBe('Bagong password · Daloy')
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

describe('assigning cards to project members', () => {
  const openCard = async (user, key) => {
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: new RegExp(`^${key} `) }))
    return screen.getByRole('combobox', { name: 'Nakatalaga' })
  }
  const optionTexts = (select) => [...select.options].map((o) => o.textContent)

  // Midnight Plans as the server sends it after inviting `email`
  const withInvited = (email, name = '') => {
    const p = midnight()
    p.members.push({ id: 'm-new', email, name, role: 'member', status: 'pending' })
    return p
  }

  it("offers the project's members by name, and lets the owner invite someone new", async () => {
    render(<App />)
    const user = userEvent.setup()
    const select = await openCard(user, 'MID-2')
    expect(optionTexts(select)).toEqual([
      'Walang nakatalaga',
      'Joana Trinidad (may-ari)',
      'Mika Santos',
      'lea (hindi pa sumasali)',
      '＋ Mag-imbita gamit ang email…',
    ])

    api.inviteMember.mockResolvedValue(withInvited('ana@example.com', 'Ana Cruz'))
    await user.selectOptions(select, '＋ Mag-imbita gamit ang email…')
    await user.type(screen.getByLabelText('Pangalan ng iimbitahan'), 'Ana Cruz')
    await user.type(screen.getByLabelText('Email ng iimbitahan'), ' Ana@Example.com ')
    await user.click(screen.getByRole('button', { name: 'Imbitahan' }))

    await waitFor(() => expect(select.value).toBe('ana@example.com'))
    expect(api.inviteMember).toHaveBeenCalledWith('p-mid', 'ana@example.com', 'Ana Cruz')
    expect(select.selectedOptions[0].textContent).toBe('Ana Cruz (hindi pa sumasali)')
    expect(screen.queryByLabelText('Email ng iimbitahan')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'I-save' }))
    await waitFor(() => expect(api.updateCard).toHaveBeenCalledWith('c2', expect.objectContaining({ assignee: 'ana@example.com' })))
  })

  it("shows why an invite didn't work, and keeps the assignee as it was", async () => {
    api.inviteMember.mockRejectedValue(new ApiError(409, 'Naimbitahan na si lea@example.com.'))
    render(<App />)
    const user = userEvent.setup()
    const select = await openCard(user, 'MID-1')
    await user.selectOptions(select, '＋ Mag-imbita gamit ang email…')
    await user.type(screen.getByLabelText('Email ng iimbitahan'), 'lea@example.com{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Naimbitahan na si lea@example.com.')
    expect(select.value).toBe('joana@example.com')
  })

  it('does not offer inviting in a project the user only joined', async () => {
    api.listProjects.mockResolvedValue([{ ...midnight(), role: 'member' }])
    render(<App />)
    const user = userEvent.setup()
    const select = await openCard(user, 'MID-2')
    expect(optionTexts(select)).not.toContain('＋ Mag-imbita gamit ang email…')
    await user.keyboard('{Escape}')
    expect(screen.getByText(/ibinahagi ni Joana Trinidad/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Mga setting ng proyekto' })).toBeNull()
  })

  it('shows names on the cards and in the list, not emails', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    // MID-1 is assigned to joana@example.com
    expect(screen.getAllByTitle('Joana Trinidad').length).toBeGreaterThan(0)
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Listahan' }))
    expect(screen.getByText('Joana Trinidad', { selector: '.assignee-name' })).toBeTruthy()
    expect(screen.queryByText('joana@example.com', { selector: '.assignee-name' })).toBeNull()
  })
})

describe('deleting from the card window', () => {
  it('names the card on the trash icon, and asks before deleting', async () => {
    render(<App />)
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: /^MID-2 / }))

    const trash = screen.getByRole('button', { name: 'Burahin ang MID-2: Write release notes' })
    expect(trash.title).toBe('Burahin ang “Write release notes”')
    await user.click(trash)
    expect(api.deleteCard).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Oo, burahin ang MID-2' }))
    await waitFor(() => expect(api.deleteCard).toHaveBeenCalledWith('c2'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('backs out of the delete with the close icon', async () => {
    render(<App />)
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: /^MID-2 / }))

    await user.click(screen.getByRole('button', { name: 'Burahin ang MID-2: Write release notes' }))
    await user.click(screen.getByRole('button', { name: 'Huwag burahin' }))

    expect(screen.queryByRole('button', { name: 'Oo, burahin ang MID-2' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Burahin ang MID-2: Write release notes' })).toBeTruthy()
    expect(api.deleteCard).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('comments on a card', () => {
  it('shows them in the card window, posts one, and counts it on the board', async () => {
    api.listComments.mockResolvedValue([
      { id: 'k1', cardId: 'c2', body: 'Sino ang susulat nito?', createdAt: new Date().toISOString(), editedAt: null, author: { email: 'mika@example.com', name: '' } },
    ])
    api.addComment.mockResolvedValue({
      id: 'k2', cardId: 'c2', body: 'Ako na.', createdAt: new Date().toISOString(), editedAt: null, author: { email: 'joana@example.com', name: 'Joana Trinidad' },
    })
    render(<App />)
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: /^MID-2 / }))

    await screen.findByText('Sino ang susulat nito?')
    expect(api.listComments).toHaveBeenCalledWith('c2')
    expect(within(screen.getByRole('region', { name: /^Mga komento/ })).getByText('Mika Santos')).toBeTruthy()
    await user.type(screen.getByRole('textbox', { name: 'Bagong komento' }), 'Ako na.')
    await user.click(screen.getByRole('button', { name: 'Magkomento' }))
    await screen.findByText('Ako na.')
    expect(api.addComment).toHaveBeenCalledWith('c2', 'Ako na.')

    // Posting doesn't save the card or close the window
    expect(api.updateCard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Isara' }))
    expect(screen.getByRole('button', { name: /^MID-2 .* 2 komento\./ })).toBeTruthy()
    expect(screen.getByTitle('2 komento')).toBeTruthy()
  })

  it('has none for a card that is still being made', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await userEvent.setup().click(newIssueButton())
    expect(screen.queryByRole('heading', { name: /Mga komento/ })).toBeNull()
    expect(api.listComments).not.toHaveBeenCalled()
  })
})

describe('your name', () => {
  it('is changed from the account button, then the board reloads to show it', async () => {
    api.updateMe.mockResolvedValue({ user: { ...JOANA, name: 'Joana T.' } })
    render(<App />)
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))
    const field = screen.getByLabelText(/^Pangalan/)
    await user.clear(field)
    await user.type(field, ' Joana T. {Enter}')

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.updateMe).toHaveBeenCalledWith('Joana T.')
    expect(api.listProjects).toHaveBeenCalledTimes(2)
    const account = screen.getByRole('button', { name: 'Iyong account (joana@example.com)' })
    expect(account.querySelector('.account-name').textContent).toBe('Joana T.')
  })

  it('is asked for when making an account', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.register.mockResolvedValue({ user: { ...JOANA, name: 'Joana' } })
    render(<App />)
    await screen.findByRole('heading', { name: 'Maligayang pagbabalik' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    await user.type(screen.getByLabelText(/^Pangalan/), 'Joana')
    await user.type(screen.getByLabelText('Email'), 'joana@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    expect(api.register).toHaveBeenCalledWith('joana@example.com', 'correct horse', 'Joana')
  })
})

describe('your profile photo', () => {
  const NEW = 'data:image/jpeg;base64,AAAA'
  const URL_1 = '/api/photos/one'
  const URL_2 = '/api/photos/two'
  const file = () => new File(['x'], 'me.png', { type: 'image/png' })

  beforeEach(() => {
    preparePhoto.mockReset().mockResolvedValue(NEW)
  })

  const openAccount = async (user) => {
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))
    return screen.getByRole('dialog')
  }
  const photoIn = (el) => el.querySelector('.avatar img')?.getAttribute('src')

  it('is uploaded on I-save, then shown in the sidebar and the board reloads', async () => {
    api.uploadPhoto.mockResolvedValue({ user: { ...JOANA, name: '', photo: URL_1 } })
    api.updateMe.mockResolvedValue({ user: { ...JOANA, name: '', photo: URL_1 } })
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    expect(within(dialog).getByRole('button', { name: 'Mag-upload ng larawan' })).toBeTruthy()

    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    // Shown straight away, but not saved yet
    expect(photoIn(dialog)).toBe(NEW)
    expect(within(dialog).getByRole('button', { name: 'Palitan ang larawan' })).toBeTruthy()
    expect(api.uploadPhoto).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('button', { name: 'I-save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.uploadPhoto).toHaveBeenCalledWith(NEW)
    expect(api.listProjects).toHaveBeenCalledTimes(2)
    expect(photoIn(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))).toBe(URL_1)
  })

  it('offers the current and previous photo and an upload when the avatar is clicked', async () => {
    const before = { ...JOANA, name: '', photo: URL_1, previousPhoto: URL_2 }
    const after = { ...before, photo: URL_2, previousPhoto: URL_1 }
    api.me.mockResolvedValue({ user: before })
    api.restorePhoto.mockResolvedValue({ user: after })
    api.updateMe.mockResolvedValue({ user: after })
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    const button = (name) => within(dialog).getByRole('button', { name })
    expect(within(dialog).queryByRole('button', { name: 'Nakaraan' })).toBeNull()

    await user.click(button('Palitan ang larawan'))
    expect(photoIn(button('Kasalukuyan'))).toBe(URL_1)
    expect(photoIn(button('Nakaraan'))).toBe(URL_2)
    expect(button('Kasalukuyan').getAttribute('aria-pressed')).toBe('true')
    // Only the choices are on screen, with a way back
    expect(within(dialog).queryByLabelText(/^Pangalan/)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'I-save' })).toBeNull()

    const click = vi.spyOn(within(dialog).getByLabelText('Pumili ng larawan'), 'click')
    await user.click(button('Mag-upload'))
    expect(click).toHaveBeenCalledOnce()

    await user.click(button('Nakaraan'))
    expect(button('Nakaraan').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('Bumalik'))
    expect(photoIn(button('Palitan ang larawan'))).toBe(URL_2)
    expect(api.restorePhoto).not.toHaveBeenCalled()
    await user.click(button('I-save'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.restorePhoto).toHaveBeenCalledOnce()
    expect(api.uploadPhoto).not.toHaveBeenCalled()
    expect(photoIn(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))).toBe(URL_2)
  })

  it('can go back to the original icon, which keeps the photo', async () => {
    const after = { ...JOANA, name: '', photo: '', previousPhoto: URL_1 }
    api.me.mockResolvedValue({ user: { ...JOANA, name: '', photo: URL_1 } })
    api.hidePhoto.mockResolvedValue({ user: after })
    api.updateMe.mockResolvedValue({ user: after })
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    const button = (name) => within(dialog).getByRole('button', { name })
    await user.click(button('Palitan ang larawan'))
    expect(button('Orihinal').textContent).toBe('JOrihinal') // the initial, then the label
    await user.click(button('Orihinal'))
    expect(button('Orihinal').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('Bumalik'))
    expect(photoIn(dialog)).toBeUndefined()
    await user.click(button('I-save'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.hidePhoto).toHaveBeenCalledOnce()
    expect(api.removePhoto).not.toHaveBeenCalled()
  })

  it('keeps a typed name while choosing a photo, and says there why a file can not be used', async () => {
    api.me.mockResolvedValue({ user: { ...JOANA, name: '', photo: URL_1 } })
    preparePhoto.mockRejectedValueOnce(new Error('Hindi mabuksan ang larawang ito'))
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    await user.type(within(dialog).getByLabelText(/^Pangalan/), 'Joana')
    await user.click(within(dialog).getByRole('button', { name: 'Palitan ang larawan' }))
    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    expect(within(dialog).getByRole('alert').textContent).toBe('Hindi mabuksan ang larawang ito')
    await user.click(within(dialog).getByRole('button', { name: 'Bumalik' }))
    expect(within(dialog).getByLabelText(/^Pangalan/).value).toBe('Joana')
  })

  it('can go back to the current photo after choosing a new file, saving no photo', async () => {
    api.me.mockResolvedValue({ user: { ...JOANA, photo: URL_1 } })
    api.updateMe.mockResolvedValue({ user: { ...JOANA, photo: URL_1 } })
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    const button = (name) => within(dialog).getByRole('button', { name })
    await user.click(button('Palitan ang larawan'))
    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    expect(button('Bago').getAttribute('aria-pressed')).toBe('true')

    await user.click(button('Kasalukuyan'))
    await user.click(button('Bumalik'))
    expect(photoIn(button('Palitan ang larawan'))).toBe(URL_1)
    await user.click(button('I-save'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.uploadPhoto).not.toHaveBeenCalled()
    expect(api.removePhoto).not.toHaveBeenCalled()
  })

  it('opens the file picker straight from the avatar when there is no photo, with a tooltip saying so', async () => {
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    const picker = within(dialog).getByLabelText('Pumili ng larawan')
    const click = vi.spyOn(picker, 'click')

    const avatar = within(dialog).getByRole('button', { name: 'Mag-upload ng larawan' })
    // The tooltip names the action, not the person
    expect(avatar.getAttribute('title')).toBe('Mag-upload ng larawan')
    expect(avatar.querySelector('.avatar').hasAttribute('title')).toBe(false)

    await user.click(avatar)
    expect(click).toHaveBeenCalledOnce()
  })

  it('is not saved when the window is cancelled', async () => {
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    await user.click(within(dialog).getByRole('button', { name: 'Kanselahin' }))
    expect(api.uploadPhoto).not.toHaveBeenCalled()
    expect(photoIn(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))).toBeUndefined()
  })

  it('is removed', async () => {
    api.me.mockResolvedValue({ user: { ...JOANA, photo: URL_1 } })
    api.removePhoto.mockResolvedValue({ user: { ...JOANA, photo: '' } })
    api.updateMe.mockResolvedValue({ user: { ...JOANA, photo: '' } })
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    expect(photoIn(dialog)).toBe(URL_1)
    await user.click(within(dialog).getByRole('button', { name: 'Alisin' }))
    expect(photoIn(dialog)).toBeUndefined()
    await user.click(within(dialog).getByRole('button', { name: 'I-save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.removePhoto).toHaveBeenCalledOnce()
    expect(photoIn(screen.getByRole('button', { name: 'Iyong account (joana@example.com)' }))).toBeUndefined()
  })

  it('says why a file can not be used, and keeps the window open when the upload fails', async () => {
    preparePhoto.mockRejectedValueOnce(new Error('Pumili ng larawang JPEG, PNG, WebP o GIF'))
    api.uploadPhoto.mockRejectedValue(new ApiError(400, 'Hanggang 300 KB lang ang larawan'))
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openAccount(user)
    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    expect(within(dialog).getByRole('alert').textContent).toBe('Pumili ng larawang JPEG, PNG, WebP o GIF')

    await user.upload(within(dialog).getByLabelText('Pumili ng larawan'), file())
    await user.click(within(dialog).getByRole('button', { name: 'I-save' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Hanggang 300 KB lang ang larawan')
    expect(api.updateMe).not.toHaveBeenCalled()
  })

  it("shows people's photos on the cards assigned to them", async () => {
    const mid = midnight()
    mid.members[0].photo = URL_1
    api.listProjects.mockResolvedValue([mid, candy()])
    render(<App />)
    const card = (await screen.findByText('Design the onboarding screens')).closest('.card')
    expect(photoIn(card)).toBe(URL_1)
  })
})

describe('the members window', () => {
  const openMembers = async (user) => {
    await screen.findByRole('heading', { name: 'Midnight Plans' })
    await user.click(screen.getByRole('button', { name: 'Mga miyembro (3)' }))
    return screen.getByRole('dialog')
  }

  it('lets the owner invite, name, send an invite again, and remove someone', async () => {
    render(<App />)
    const user = userEvent.setup()
    const dialog = await openMembers(user)
    expect(dialog.textContent).toMatch('Mika Santosmika@example.com')
    expect(dialog.textContent).toMatch('lea@example.com · hindi pa sumasali')

    const after = midnight()
    after.members.push({ id: 'm-new', email: 'ana@example.com', name: '', role: 'member', status: 'pending' })
    api.inviteMember.mockResolvedValue(after)
    await user.type(screen.getByLabelText('Email ng iimbitahan'), 'ana@example.com{Enter}')
    expect(await screen.findByText('ana@example.com')).toBeTruthy()
    expect(api.inviteMember).toHaveBeenCalledWith('p-mid', 'ana@example.com', '')

    const named = midnight()
    named.members[2].name = 'Lea Reyes'
    api.renameMember.mockResolvedValue(named)
    await user.click(screen.getByRole('button', { name: 'Palitan ang pangalan ni lea@example.com' }))
    await user.type(screen.getByLabelText('Pangalan ni lea@example.com'), 'Lea Reyes{Enter}')
    expect(await screen.findByText('Lea Reyes')).toBeTruthy()
    expect(api.renameMember).toHaveBeenCalledWith('p-mid', 'm-lea', 'Lea Reyes')
    // Mika joined, so only she can change her name
    expect(screen.queryByRole('button', { name: 'Palitan ang pangalan ni mika@example.com' })).toBeNull()

    await user.click(screen.getAllByRole('button', { name: 'Ipadala muli' })[0])
    expect(api.resendInvite).toHaveBeenCalledWith('p-mid', 'm-lea')
    expect(await screen.findByRole('button', { name: 'Naipadala' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Alisin' }))
    await user.click(screen.getByRole('button', { name: 'Oo, alisin' }))
    await waitFor(() => expect(screen.queryByText('mika@example.com')).toBeNull())
    expect(api.removeMember).toHaveBeenCalledWith('p-mid', 'm-mika')
  })

  it('lets a member leave, which closes the project', async () => {
    api.me.mockResolvedValue({ user: { id: 'u2', email: 'mika@example.com' } })
    api.listProjects.mockResolvedValue([{ ...midnight(), role: 'member' }, candy()])
    render(<App />)
    const user = userEvent.setup()
    await openMembers(user)
    expect(screen.queryByLabelText('Email ng iimbitahan')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Alisin' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Umalis' }))
    await user.click(screen.getByRole('button', { name: 'Oo, umalis sa proyekto' }))
    expect(await screen.findByRole('heading', { name: 'Candy Club' })).toBeTruthy()
    expect(api.removeMember).toHaveBeenCalledWith('p-mid', 'm-mika')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('opening an invite link', () => {
  const TOKEN = 'i'.repeat(43)
  const INVITE = { email: 'mika@example.com', projectName: 'Shared Plans', invitedBy: 'joana@example.com' }
  const openInviteLink = () => window.history.replaceState(null, '', `/#invite=${TOKEN}`)
  const shared = () => ({ ...candy(), id: 'p-shared', name: 'Shared Plans', role: 'member' })

  afterEach(() => window.history.replaceState(null, '', '/'))

  it('says who invited you on the login screen, then joins after logging in', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.checkInvite.mockResolvedValue(INVITE)
    api.login.mockResolvedValue({ user: { id: 'u2', email: 'mika@example.com' } })
    api.acceptInvite.mockResolvedValue({ projectId: 'p-shared' })
    openInviteLink()
    render(<App />)

    expect((await screen.findByText(/Inimbitahan ka ni joana@example.com/)).textContent).toMatch('Shared Plans')
    expect(window.location.hash).toBe('')
    expect(api.checkInvite).toHaveBeenCalledWith(TOKEN)
    expect(screen.getByLabelText('Email').value).toBe('mika@example.com')

    api.listProjects.mockResolvedValue([shared()])
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/^Password/), 'mika password')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    expect(await screen.findByRole('heading', { name: 'Shared Plans' })).toBeTruthy()
    expect(api.acceptInvite).toHaveBeenCalledExactlyOnceWith(TOKEN)
    expect(await screen.findByText(/^Sumali ka na sa proyekto/)).toBeTruthy()
  })

  it('joins straight away when already logged in', async () => {
    api.acceptInvite.mockResolvedValue({ projectId: 'p-shared' })
    api.listProjects.mockResolvedValueOnce([midnight()]).mockResolvedValue([midnight(), shared()])
    openInviteLink()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Shared Plans' })).toBeTruthy()
    expect(api.acceptInvite).toHaveBeenCalledExactlyOnceWith(TOKEN)
  })

  it('says why when the link is for another email', async () => {
    api.acceptInvite.mockRejectedValue(new ApiError(403, 'Para kay mika@example.com ang imbitasyong ito.'))
    openInviteLink()
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toMatch('Hindi nakasali sa proyekto: Para kay mika@example.com')
    expect(screen.getByRole('heading', { name: 'Midnight Plans' })).toBeTruthy()
  })

  it('says so on the login screen when the link no longer works', async () => {
    api.me.mockRejectedValue(notLoggedIn())
    api.checkInvite.mockRejectedValue(new ApiError(400, 'Hindi na gumagana ang imbitasyong ito.'))
    openInviteLink()
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toBe('Hindi na gumagana ang imbitasyong ito.')
    expect(screen.getByLabelText('Email').value).toBe('')
  })
})
