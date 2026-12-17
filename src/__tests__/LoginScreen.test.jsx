// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LoginScreen from '../LoginScreen'
import { deferred } from './fixtures'

afterEach(cleanup)

function setup({
  notice = null,
  initialMode,
  onLogin = vi.fn().mockResolvedValue(),
  onRegister = vi.fn().mockResolvedValue(),
  onForgot = vi.fn().mockResolvedValue(null),
} = {}) {
  render(
    <LoginScreen notice={notice} initialMode={initialMode} onLogin={onLogin} onRegister={onRegister} onForgot={onForgot} />,
  )
  return { user: userEvent.setup(), onLogin, onRegister, onForgot }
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
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    expect(onLogin).toHaveBeenCalledWith('joana@example.com', 'correct horse', true)
    expect(onRegister).not.toHaveBeenCalled()
  })

  it('remembers the login by default, and not when "Tandaan ako" is unticked', async () => {
    const { user, onLogin } = setup()
    const remember = screen.getByRole('checkbox', { name: 'Tandaan ako' })
    expect(remember.checked).toBe(true)

    await user.click(remember)
    expect(remember.checked).toBe(false)
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    expect(onLogin).toHaveBeenCalledWith('joana@example.com', 'correct horse', false)
  })

  it('offers "Tandaan ako" only when logging in', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    expect(screen.queryByRole('checkbox', { name: 'Tandaan ako' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    await user.click(screen.getByRole('button', { name: 'Nakalimutan ang password?' }))
    expect(screen.queryByRole('checkbox', { name: 'Tandaan ako' })).toBeNull()
  })

  it('shows why logging in failed, and lets you try again', async () => {
    const onLogin = vi.fn().mockRejectedValueOnce(new Error('Mali ang email o password')).mockResolvedValue()
    const { user } = setup({ onLogin })
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Mali ang email o password')
    const button = screen.getByRole('button', { name: 'Mag-log in' })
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
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))

    const busy = screen.getByRole('button', { name: 'Sandali…' })
    expect(busy.disabled).toBe(true)
    await user.click(busy)
    expect(onLogin).toHaveBeenCalledOnce()
  })

  it('switches to making an account, with a new-password field that needs 8 characters', async () => {
    const { user, onRegister, onLogin } = setup()
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))

    expect(screen.getByRole('heading', { name: 'Gumawa ng account' })).toBeTruthy()
    expect(password().autocomplete).toBe('new-password')
    expect(password().minLength).toBe(8)
    expect(screen.getByText('Hindi bababa sa 8 character')).toBeTruthy()

    await user.type(screen.getByLabelText(/^Pangalan/), '  Joana Trinidad ')
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'correct horse')
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    expect(onRegister).toHaveBeenCalledWith('joana@example.com', 'correct horse', 'Joana Trinidad')
    expect(onLogin).not.toHaveBeenCalled()
  })

  it('fills in the name and email an invite was sent with', async () => {
    render(
      <LoginScreen
        initialMode="create"
        invite={{ email: 'mika@example.com', name: 'Mika', projectName: 'Shared', invitedBy: 'Joana' }}
        onLogin={vi.fn()}
        onRegister={vi.fn()}
        onForgot={vi.fn()}
      />,
    )
    expect(screen.getByLabelText(/^Pangalan/).value).toBe('Mika')
    expect(email().value).toBe('mika@example.com')
    expect(screen.getByText(/Inimbitahan ka ni Joana/)).toBeTruthy()
  })

  it('does not ask for a name when logging in', () => {
    setup()
    expect(screen.queryByLabelText(/^Pangalan/)).toBeNull()
  })

  it('clears the error when switching between logging in and making an account', async () => {
    const { user } = setup({ onLogin: vi.fn().mockRejectedValue(new Error('Mali ang email o password')) })
    await user.type(email(), 'joana@example.com')
    await user.type(password(), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
  })

  it('shows a notice, such as the session having ended', () => {
    setup({ notice: 'Natapos na ang iyong session. Mag-log in muli.' })
    expect(screen.getByRole('status').textContent).toBe('Natapos na ang iyong session. Mag-log in muli.')
  })
})

describe('LoginScreen: forgot password', () => {
  const forgotHeading = () => screen.queryByRole('heading', { name: 'Nakalimutan ang password?' })

  it('offers "Nakalimutan ang password?" only when logging in', async () => {
    const { user } = setup()
    expect(screen.getByRole('button', { name: 'Nakalimutan ang password?' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Gumawa ng account' }))
    expect(screen.queryByRole('button', { name: 'Nakalimutan ang password?' })).toBeNull()
  })

  it('asks only for the email, keeping what was typed, and sends the link', async () => {
    const { user, onForgot, onLogin } = setup()
    await user.type(email(), 'joana@example.com')
    await user.click(screen.getByRole('button', { name: 'Nakalimutan ang password?' }))

    expect(forgotHeading()).toBeTruthy()
    expect(screen.queryByLabelText(/^Password/)).toBeNull()
    expect(email().value).toBe('joana@example.com')

    await user.click(screen.getByRole('button', { name: 'Ipadala ang reset link' }))
    expect(onForgot).toHaveBeenCalledWith('joana@example.com')
    expect(onLogin).not.toHaveBeenCalled()
    const sent = await screen.findByRole('status')
    expect(sent.textContent).toMatch('Kung may account na gumagamit ng joana@example.com, papunta na ang link para pumili ng bagong password.')
    // While developing there is no email: say where the link is
    expect(sent.textContent).toMatch('lalabas ang link sa terminal kung saan tumatakbo ang server')
  })

  it('lets you send the link again', async () => {
    const { user, onForgot } = setup({ initialMode: 'forgot' })
    await user.type(email(), 'joana@example.com')
    await user.click(screen.getByRole('button', { name: 'Ipadala ang reset link' }))
    await user.click(await screen.findByRole('button', { name: 'Ipadala muli' }))
    expect(onForgot).toHaveBeenCalledTimes(2)
  })

  it('shows why sending failed, without saying it was sent', async () => {
    const { user } = setup({
      initialMode: 'forgot',
      onForgot: vi.fn().mockRejectedValue(new Error('Masyadong maraming hiningi na reset email. Subukang muli pagkalipas ng 60 minuto.')),
    })
    await user.type(email(), 'joana@example.com')
    await user.click(screen.getByRole('button', { name: 'Ipadala ang reset link' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Masyadong maraming hiningi na reset email. Subukang muli pagkalipas ng 60 minuto.')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ipadala ang reset link' }).disabled).toBe(false)
  })

  it('goes back to logging in, without the sent message', async () => {
    const { user } = setup({ initialMode: 'forgot' })
    await user.type(email(), 'joana@example.com')
    await user.click(screen.getByRole('button', { name: 'Ipadala ang reset link' }))
    await screen.findByRole('status')

    await user.click(screen.getByRole('button', { name: 'Mag-log in' }))
    expect(screen.getByRole('heading', { name: 'Maligayang pagbabalik' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    expect(password()).toBeTruthy()
  })
})
