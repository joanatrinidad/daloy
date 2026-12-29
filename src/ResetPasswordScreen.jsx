import { useState } from 'react'
import { usePageTitle } from './pageTitle'
import { BaybayinMark } from './ui'

// Shown when the app is opened from a "forgot password" link.
// onReset(password) resolves once the new password is saved (and the user is
// logged in), or throws an error whose message is shown above the button.
// onRequestNew: go to the screen that sends a new link.
export default function ResetPasswordScreen({ onReset, onRequestNew }) {
  usePageTitle('Bagong password')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await onReset(password)
      // Logged in: this screen goes away
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card form" onSubmit={submit} aria-labelledby="reset-title">
        <BaybayinMark size={32} />
        <h1 id="reset-title">Bagong password</h1>
        <p className="auth-sub">Pumili ng bagong password. Mala-log out ang lahat ng iba pang browser na gumagamit ng iyong account.</p>

        <label className="field">
          <span>Bagong password</span>
          <input
            type="password"
            autoComplete="new-password"
            required
            autoFocus
            minLength={8}
            aria-describedby="new-password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <small id="new-password-hint" className="auth-hint">
            Hindi bababa sa 8 character
          </small>
        </label>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="btn primary auth-submit" disabled={busy}>
          {busy ? 'Sandali…' : 'I-save ang bagong password'}
        </button>

        <p className="auth-switch">
          Hindi gumagana ang link?{' '}
          <button type="button" className="link-btn" onClick={onRequestNew}>
            Humingi ng bago
          </button>
        </p>
      </form>
    </div>
  )
}
