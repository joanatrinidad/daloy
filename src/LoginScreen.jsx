import { useState } from 'react'
import { BaybayinMark } from './ui'

// Log in, or switch to making a new account.
// onLogin / onRegister(email, password) resolve when done, or throw an error
// whose message is shown above the button.
export default function LoginScreen({ notice, onLogin, onRegister }) {
  const [creating, setCreating] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await (creating ? onRegister : onLogin)(email, password)
      // Logged in: this screen goes away
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const switchMode = () => {
    setCreating((c) => !c)
    setError(null)
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card form" onSubmit={submit} aria-labelledby="auth-title">
        <BaybayinMark size={32} />
        <h1 id="auth-title">{creating ? 'Gumawa ng account' : 'Maligayang pagbabalik'}</h1>
        <p className="auth-sub">{creating ? 'Create an account to keep your projects.' : 'Log in to see your projects.'}</p>

        {notice && (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        )}

        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={creating ? 'new-password' : 'current-password'}
            required
            minLength={creating ? 8 : undefined}
            aria-describedby={creating ? 'password-hint' : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {creating && (
            <small id="password-hint" className="auth-hint">
              At least 8 characters
            </small>
          )}
        </label>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="btn primary auth-submit" disabled={busy}>
          {busy ? 'Sandali…' : creating ? 'Create account' : 'Log in'}
        </button>

        <p className="auth-switch">
          {creating ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" className="link-btn" onClick={switchMode}>
            {creating ? 'Log in' : 'Create an account'}
          </button>
        </p>
      </form>
    </div>
  )
}
