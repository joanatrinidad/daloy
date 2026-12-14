// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LoginScreen from '../LoginScreen'
import { deferred } from './fixtures'

afterEach(cleanup)

function setup({ notice = null, onLogin = vi.fn().mockResolvedValue(), onRegister = vi.fn().mockResolvedValue() } = {}) {
  render(<LoginScreen notice={notice} onLogin={onLogin} onRegister={onRegister} />)
  return { user: userEvent.setup(), onLogin, onRegister }
}

const email = () => screen.getByLabelText('Email')
const password = () => screen.getByLabelText(/^Password/)

describe('LoginScreen', () => {
  it('logs in with what was typed', async () => {
    const { user, onLogin, onRegister } = setup()
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
    expect(email().autocomplete).toBe('email')
    expect(password().autocomplete).toBe('current-password')

    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(onLogin).toHaveBeenCalledWith('joana@example.com', 'correct horse')
    expect(onRegister).not.toHaveBeenCalled()
  })

  it('shows why logging in failed, and lets you try again', async () => {
    const onLogin = vi.fn().mockRejectedValueOnce(new Error('Wrong email or password')).mockResolvedValue()
    const { user } = setup({ onLogin })
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password')
    const button = screen.getByRole('button', { name: 'Log in' })
    expect(button.disabled).toBe(false)
    await user.click(button)
    expect(onLogin).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('turns the button off while waiting, so the form is not sent twice', async () => {
    const pending = deferred()
    const { user, onLogin } = setup({ onLogin: vi.fn().mockReturnValue(pending.promise) })
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    const busy = screen.getByRole('button', { name: 'Sandali…' })
    expect(busy.disabled).toBe(true)
    await user.click(busy)
    expect(onLogin).toHaveBeenCalledOnce()
  })

  it('switches to making an account, with a new-password field that needs 8 characters', async () => {
    const { user, onRegister, onLogin } = setup()
    await user.click(screen.getByRole('button', { name: 'Create an account' }))

    expect(screen.getByRole('heading', { name: 'Gumawa ng account' })).toBeTruthy()
    expect(password().autocomplete).toBe('new-password')
    expect(password().minLength).toBe(8)
    expect(screen.getByText('At least 8 characters')).toBeTruthy()

    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(onRegister).toHaveBeenCalledWith('joana@example.com', 'correct horse')
    expect(onLogin).not.toHaveBeenCalled()
  })

  it('clears the error when switching between logging in and making an account', async () => {
    const { user } = setup({ onLogin: vi.fn().mockRejectedValue(new Error('Wrong email or password')) })
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
  })

  it('shows a notice, such as the session having ended', () => {
    setup({ notice: 'Your session has ended. Please log in again.' })
    expect(screen.getByRole('status').textContent).toBe('Your session has ended. Please log in again.')
  })
})
