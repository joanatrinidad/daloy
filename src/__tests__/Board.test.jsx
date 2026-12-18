// @vitest-environment jsdom
// Drags a card with the keyboard (Space to pick up, Space to drop, Escape to
// cancel) and checks the board asks for the order to be saved either way.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Board from '../Board'
import { DECOR } from '../theme'
import { midnight } from './fixtures'

afterEach(cleanup)

function renderBoard(project = midnight()) {
  const dispatch = vi.fn()
  render(
    <Board
      project={project}
      matches={() => true}
      filtered={false}
      dispatch={dispatch}
      onOpen={() => {}}
      decor={DECOR.dark}
      people={[]}
    />,
  )
  return dispatch
}

const types = (dispatch) => dispatch.mock.calls.map(([a]) => a.type)

// Picks the card up with Space. dnd-kit only starts listening for the next
// key after a timeout, so wait for that.
async function pickUp(name) {
  const card = screen.getByRole('button', { name })
  card.focus()
  fireEvent.keyDown(card, { code: 'Space', key: ' ' })
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

const press = (code, key) => fireEvent.keyDown(document.activeElement, { code, key })

describe('Board', () => {
  it('asks to save the order when a drag ends', async () => {
    const dispatch = renderBoard()
    await pickUp(/^MID-1 /)
    press('Space', ' ')
    await waitFor(() => expect(types(dispatch).at(-1)).toBe('DRAG_END'))
  })

  it('asks to save the order when a drag is cancelled', async () => {
    const dispatch = renderBoard()
    await pickUp(/^MID-1 /)
    press('Escape', 'Escape')
    await waitFor(() => expect(types(dispatch)).toEqual(['DRAG_END']))
  })

  it('does not save anything when a card is only opened', () => {
    const dispatch = renderBoard()
    const card = screen.getByRole('button', { name: /^MID-1 / })
    fireEvent.keyDown(card, { code: 'Enter', key: 'Enter' })
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('shows how many comments a card has, and nothing for none', () => {
    const project = midnight()
    project.cards.c1.commentCount = 3
    project.cards.c2.commentCount = 0
    renderBoard(project)
    expect(screen.getByRole('button', { name: /^MID-1 .*\. 3 komento\. Pindutin/ })).toBeTruthy()
    expect(screen.getByTitle('3 komento').textContent).toBe('3')
    expect(screen.getByRole('button', { name: /^MID-2 / }).getAttribute('aria-label')).not.toMatch('komento')
    expect(screen.queryByTitle('0 komento')).toBeNull()
  })
})
