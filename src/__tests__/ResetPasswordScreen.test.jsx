// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ResetPasswordScreen from '../ResetPasswordScreen'
import { deferred } from './fixtures'

afterEach(cleanup)

function setup({ onReset = vi.fn().mockResolvedValue(), onRequestNew = vi.fn() } = {}) {
  render(<ResetPasswordScreen onReset={onReset} onRequestNew={onRequestNew} />)
  return { user: userEvent.setup(), onReset, onRequestNew }
}

const newPassword = () => screen.getByLabelText(/^Bagong password/, { selector: 'input' })

describe('ResetPasswordScreen', () => {
  it('asks for a new password of at least 8 characters and saves it', async () => {
    const { user, onReset } = setup()
    expect(screen.getByRole('heading', { name: 'Bagong password' })).toBeTruthy()
    expect(newPassword().autocomplete).toBe('new-password')
    expect(newPassword().minLength).toBe(8)

    await user.type(newPassword(), 'brand new password')
    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    expect(onReset).toHaveBeenCalledWith('brand new password')
  })

  it('turns the button off while saving', async () => {
    const pending = deferred()
    const { user, onReset } = setup({ onReset: vi.fn().mockReturnValue(pending.promise) })
    await user.type(newPassword(), 'brand new password')
    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    const busy = screen.getByRole('button', { name: 'Sandali…' })
    expect(busy.disabled).toBe(true)
    await user.click(busy)
    expect(onReset).toHaveBeenCalledOnce()
  })

  it('shows why saving failed, and lets you try again', async () => {
    const { user, onReset } = setup({
      onReset: vi.fn().mockRejectedValueOnce(new Error("Hindi na gumagana ang reset link na ito. Humingi ng bago.")),
    })
    await user.type(newPassword(), 'brand new password')
    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    expect((await screen.findByRole('alert')).textContent).toBe("Hindi na gumagana ang reset link na ito. Humingi ng bago.")

    await user.click(screen.getByRole('button', { name: 'I-save ang bagong password' }))
    expect(onReset).toHaveBeenCalledTimes(2)
  })

  it('goes to ask for a new link', async () => {
    const { user, onRequestNew, onReset } = setup()
    await user.click(screen.getByRole('button', { name: 'Humingi ng bago' }))
    expect(onRequestNew).toHaveBeenCalledOnce()
    expect(onReset).not.toHaveBeenCalled()
  })
})
