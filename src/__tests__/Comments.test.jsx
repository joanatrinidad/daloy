// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api'
import Comments from '../Comments'
import { deferred, midnight } from './fixtures'

const ME = 'joana@example.com'
const people = midnight().members

const comment = (id, body, email, extra = {}) => ({
  id,
  cardId: 'c1',
  body,
  createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  editedAt: null,
  author: { email, name: '' },
  ...extra,
})

let actions

beforeEach(() => {
  actions = {
    list: vi.fn().mockResolvedValue([]),
    add: vi.fn(),
    edit: vi.fn(),
    remove: vi.fn().mockResolvedValue(undefined),
  }
})

afterEach(cleanup)

function renderComments(props = {}) {
  return render(<Comments cardId="c1" actions={actions} me={ME} people={people} {...props} />)
}

const box = () => screen.getByRole('textbox', { name: 'Bagong komento' })
const items = () => screen.queryAllByRole('listitem')

describe('Comments', () => {
  it('says it is loading, then that there are none yet', async () => {
    const loading = deferred()
    actions.list.mockReturnValue(loading.promise)
    renderComments()
    expect(screen.getByText('Kinukuha ang mga komento…')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()

    await act(async () => loading.resolve([]))
    expect(screen.getByText('Wala pang komento. Ikaw na ang mauna.')).toBeTruthy()
    expect(actions.list).toHaveBeenCalledWith('c1')
  })

  it('shows each comment with who wrote it, when, and whether it was changed', async () => {
    actions.list.mockResolvedValue([
      comment('k1', 'Tapos na ang draft.\nPaki-check.', 'mika@example.com'),
      comment('k2', 'Sige', ME, { editedAt: new Date().toISOString() }),
      // Left the project: the name on their account
      comment('k3', 'Paalam', 'gone@example.com', { author: { email: 'gone@example.com', name: 'Ana Cruz' } }),
    ])
    renderComments()
    await waitFor(() => expect(items()).toHaveLength(3))
    const [mika, mine, gone] = items()

    expect(within(mika).getByText('Mika Santos')).toBeTruthy()
    expect(within(mika).getByText('5 minuto ang nakalipas')).toBeTruthy()
    // Line breaks are kept
    expect(within(mika).getByText(/Tapos na ang draft\./).textContent).toBe('Tapos na ang draft.\nPaki-check.')
    expect(within(mika).queryByText('· binago')).toBeNull()

    expect(within(mine).getByText(/Joana Trinidad/).textContent).toBe('Joana Trinidad (ikaw)')
    expect(within(mine).getByText('· binago')).toBeTruthy()

    expect(within(gone).getByText('Ana Cruz')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Mga komento 3' })).toBeTruthy()
  })

  it('posts a comment, shows it and empties the box', async () => {
    renderComments()
    const user = userEvent.setup()
    await screen.findByText(/Wala pang komento/)
    const send = screen.getByRole('button', { name: 'Magkomento' })
    expect(send.disabled).toBe(true)

    actions.add.mockResolvedValue(comment('k9', 'Ayos!', ME))
    await user.type(box(), '  Ayos!  ')
    await user.click(send)

    expect(actions.add).toHaveBeenCalledWith('c1', 'Ayos!')
    await waitFor(() => expect(items()).toHaveLength(1))
    expect(within(items()[0]).getByText('Ayos!')).toBeTruthy()
    expect(box().value).toBe('')
  })

  it('sends with Ctrl+Enter, while Enter alone starts a new line', async () => {
    actions.add.mockResolvedValue(comment('k9', 'Una\nPangalawa', ME))
    renderComments()
    const user = userEvent.setup()
    await screen.findByText(/Wala pang komento/)
    await user.type(box(), 'Una{Enter}Pangalawa')
    expect(actions.add).not.toHaveBeenCalled()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(actions.add).toHaveBeenCalledWith('c1', 'Una\nPangalawa')
  })

  it("shows why a comment couldn't be sent, and keeps what was written", async () => {
    actions.add.mockRejectedValue(new ApiError(404, 'Hindi nahanap ang card'))
    renderComments()
    const user = userEvent.setup()
    await screen.findByText(/Wala pang komento/)
    await user.type(box(), 'Nandiyan ka pa?')
    await user.click(screen.getByRole('button', { name: 'Magkomento' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Hindi nahanap ang card')
    expect(box().value).toBe('Nandiyan ka pa?')
  })

  it("says why the comments couldn't be loaded, and tries again", async () => {
    actions.list.mockRejectedValueOnce(new ApiError(0, 'Hindi maabot ang server'))
    renderComments()
    expect((await screen.findByRole('alert')).textContent).toBe('Hindi makuha ang mga komento: Hindi maabot ang server')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Subukang muli' }))
    await screen.findByText(/Wala pang komento/)
    expect(actions.list).toHaveBeenCalledTimes(2)
  })

  it('lets the author change their own comment, and no one else', async () => {
    actions.list.mockResolvedValue([comment('k1', 'Typo', ME), comment('k2', 'Kay Mika', 'mika@example.com')])
    renderComments()
    const user = userEvent.setup()
    await waitFor(() => expect(items()).toHaveLength(2))
    expect(within(items()[1]).queryByRole('button', { name: 'Baguhin' })).toBeNull()

    await user.click(within(items()[0]).getByRole('button', { name: 'Baguhin' }))
    const field = screen.getByRole('textbox', { name: 'Baguhin ang komento' })
    expect(field.value).toBe('Typo')
    actions.edit.mockResolvedValue(comment('k1', 'Ayos na', ME, { editedAt: new Date().toISOString() }))
    await user.clear(field)
    await user.type(field, 'Ayos na')
    await user.click(screen.getByRole('button', { name: 'I-save' }))

    expect(actions.edit).toHaveBeenCalledWith('k1', 'Ayos na')
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Baguhin ang komento' })).toBeNull())
    expect(within(items()[0]).getByText('Ayos na')).toBeTruthy()
    expect(within(items()[0]).getByText('· binago')).toBeTruthy()
  })

  it('closes only the edit box on Escape, not the card window', async () => {
    const windowKeys = vi.fn()
    window.addEventListener('keydown', windowKeys)
    try {
      actions.list.mockResolvedValue([comment('k1', 'Typo', ME)])
      renderComments()
      const user = userEvent.setup()
      await waitFor(() => expect(items()).toHaveLength(1))
      await user.click(screen.getByRole('button', { name: 'Baguhin' }))
      windowKeys.mockClear()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('textbox', { name: 'Baguhin ang komento' })).toBeNull()
      expect(windowKeys).not.toHaveBeenCalled()
      expect(actions.edit).not.toHaveBeenCalled()

      // A new comment with something written keeps the window open too...
      await user.type(box(), 'Hindi pa tapos')
      windowKeys.mockClear()
      await user.keyboard('{Escape}')
      expect(windowKeys).not.toHaveBeenCalled()
      expect(box().value).toBe('Hindi pa tapos')

      // ...but an empty box lets Escape close it
      await user.clear(box())
      windowKeys.mockClear()
      await user.keyboard('{Escape}')
      expect(windowKeys).toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', windowKeys)
    }
  })

  it('lets a member delete only their own comments, after asking', async () => {
    actions.list.mockResolvedValue([comment('k1', 'Akin', ME), comment('k2', 'Kay Mika', 'mika@example.com')])
    renderComments()
    const user = userEvent.setup()
    await waitFor(() => expect(items()).toHaveLength(2))
    expect(within(items()[1]).queryByRole('button', { name: 'Burahin' })).toBeNull()

    await user.click(within(items()[0]).getByRole('button', { name: 'Burahin' }))
    expect(actions.remove).not.toHaveBeenCalled()
    await user.click(within(items()[0]).getByRole('button', { name: 'Oo, burahin' }))
    expect(actions.remove).toHaveBeenCalledWith('c1', 'k1')
    await waitFor(() => expect(items()).toHaveLength(1))
    expect(within(items()[0]).getByText('Kay Mika')).toBeTruthy()
  })

  it("lets the project's owner delete anyone's comment, and says why it couldn't", async () => {
    actions.list.mockResolvedValue([comment('k2', 'Kay Mika', 'mika@example.com')])
    actions.remove.mockRejectedValue(new ApiError(404, 'Hindi nahanap ang komento'))
    renderComments({ canModerate: true })
    const user = userEvent.setup()
    await waitFor(() => expect(items()).toHaveLength(1))
    expect(within(items()[0]).queryByRole('button', { name: 'Baguhin' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Burahin' }))
    await user.click(screen.getByRole('button', { name: 'Oo, burahin' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Hindi nahanap ang komento')
    expect(items()).toHaveLength(1)
  })
})
