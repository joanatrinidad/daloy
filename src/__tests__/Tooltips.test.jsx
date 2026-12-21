// @vitest-environment jsdom
// The app-wide tooltip: shows an element's title on hover, hides the
// browser's own while it does, and puts the title back after.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import Tooltips from '../Tooltips'

afterEach(cleanup)

function ArmButton() {
  const [armed, setArmed] = useState(false)
  return (
    <button title={armed ? 'I-click muli para burahin' : 'Burahin'} onClick={() => setArmed(true)}>
      Basura
    </button>
  )
}

describe('Tooltips', () => {
  it('shows the title on hover and puts it back on leave', async () => {
    render(
      <>
        <button title="Burahin ang “UI Bugfix”">Basura</button>
        <Tooltips />
      </>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Basura' })

    await user.hover(button)
    const tip = await screen.findByRole('tooltip')
    expect(tip.textContent).toBe('Burahin ang “UI Bugfix”')
    expect(button.hasAttribute('title')).toBe(false)
    expect(button.getAttribute('aria-describedby')).toBe(tip.id)

    await user.unhover(button)
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(button.title).toBe('Burahin ang “UI Bugfix”')
    expect(button.hasAttribute('aria-describedby')).toBe(false)
  })

  it('shows the new text when a click changes the title', async () => {
    render(
      <>
        <ArmButton />
        <Tooltips />
      </>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Basura' })

    await user.hover(button)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Burahin')

    await user.click(button)
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('I-click muli para burahin'))
    expect(button.hasAttribute('title')).toBe(false)

    await user.unhover(button)
    expect(button.title).toBe('I-click muli para burahin')
  })

  it('leaves form fields alone, whose titles Chrome may fill with autofill notes', async () => {
    render(
      <>
        <select title="overall type: UNKNOWN_TYPE" aria-label="Uri">
          <option>Gawain</option>
        </select>
        <Tooltips />
      </>,
    )
    const user = userEvent.setup()
    const select = screen.getByRole('combobox', { name: 'Uri' })

    await user.hover(select)
    await new Promise((r) => setTimeout(r, 450))
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(select.title).toBe('overall type: UNKNOWN_TYPE')
  })

  it('hides on Escape and stays hidden until the pointer leaves', async () => {
    render(
      <>
        <button title="Isara">✕</button>
        <Tooltips />
      </>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: '✕' })

    await user.hover(button)
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(button.hasAttribute('title')).toBe(false)

    await user.unhover(button)
    expect(button.title).toBe('Isara')
  })
})
