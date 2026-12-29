import { useState } from 'react'
import { usePageTitle } from './pageTitle'
import { BaybayinMark } from './ui'

// tab: what the browser tab says
const MODES = {
  login: {
    tab: 'Mag-log in',
    title: 'Maligayang pagbabalik',
    sub: 'Mag-log in para makita ang iyong mga proyekto.',
    submit: 'Mag-log in',
  },
  create: {
    tab: 'Gumawa ng account',
    title: 'Gumawa ng account',
    sub: 'Gumawa ng account para maitago ang iyong mga proyekto.',
    submit: 'Gumawa ng account',
  },
  forgot: {
    tab: 'Nakalimutan ang password',
    title: 'Nakalimutan ang password?',
    sub: 'Ilagay ang email ng iyong account at padadalhan ka namin ng link para pumili ng bagong password.',
    submit: 'Ipadala ang reset link',
  },
}

// Log in, make a new account, or ask for a "forgot password" email.
// onLogin(email, password, remember), onRegister(email, password, name) and
// onForgot(email) resolve when done,
// or throw an error whose message is shown above the button.
// initialMode: which of the three to start in ('login', 'create', 'forgot').
// invite: opened from a project invite link: { email, name, projectName,
// invitedBy } to say who invited them (and fill in the email and name), or
// { problem } when the link no longer works.
export default function LoginScreen({ notice, invite = null, initialMode = 'login', onLogin, onRegister, onForgot }) {
  const [mode, setMode] = useState(initialMode)
  const [email, setEmail] = useState(invite?.email ?? '')
  // New accounts only: what others see instead of the email
  const [name, setName] = useState(invite?.name ?? '')
  const [password, setPassword] = useState('')
  // "Tandaan ako": stay logged in after the browser closes
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  // The email a reset link was last sent to
  const [sentTo, setSentTo] = useState(null)

  const text = MODES[mode]
  usePageTitle(text.tab)
  const creating = mode === 'create'

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'forgot') {
        await onForgot(email)
        setSentTo(email.trim())
        setBusy(false)
      } else {
        await (creating ? onRegister(email, password, name.trim()) : onLogin(email, password, remember))
        // Logged in: this screen goes away
      }
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const goTo = (next) => {
    setMode(next)
    setError(null)
    setSentTo(null)
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card form" onSubmit={submit} aria-labelledby="auth-title">
        <BaybayinMark size={32} />
        <h1 id="auth-title">{text.title}</h1>
        <p className="auth-sub">{text.sub}</p>

        {notice && (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        )}

        {invite?.email && (
          <p className="auth-notice" role="status">
            Inimbitahan ka ni {invite.invitedBy} sa proyektong <strong>{invite.projectName}</strong>. Mag-log in o gumawa
            ng account gamit ang <strong>{invite.email}</strong> para sumali.
          </p>
        )}
        {invite?.problem && (
          <p className="error" role="alert">
            {invite.problem}
          </p>
        )}

        {sentTo && (
          <div className="auth-notice" role="status">
            <p>
              Kung may account na gumagamit ng {sentTo}, papunta na ang link para pumili ng bagong password. Gagana ito nang 1 oras.
            </p>
            {import.meta.env.DEV && (
              <p className="auth-hint">Hindi pa nakakapagpadala ng email ang Daloy: lalabas ang link sa terminal kung saan tumatakbo ang server.</p>
            )}
          </div>
        )}

        {creating && (
          <label className="field">
            <span>Pangalan</span>
            <input
              autoComplete="name"
              maxLength={60}
              placeholder="Hal. Joana Trinidad"
              aria-describedby="name-hint"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <small id="name-hint" className="auth-hint">
              Ito ang makikita ng iba sa mga gawain. Puwedeng palitan mamaya.
            </small>
          </label>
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
        {mode !== 'forgot' && (
          <div className="auth-password">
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
                  Hindi bababa sa 8 character
                </small>
              )}
            </label>
            {mode === 'login' && (
              <div className="auth-row">
                <label className="auth-remember">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Tandaan ako
                </label>
                <button type="button" className="link-btn auth-forgot" onClick={() => goTo('forgot')}>
                  Nakalimutan ang password?
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="btn primary auth-submit" disabled={busy}>
          {busy ? 'Sandali…' : sentTo ? 'Ipadala muli' : text.submit}
        </button>

        <p className="auth-switch">
          {mode === 'login' ? 'Bago ka rito?' : mode === 'create' ? 'May account ka na?' : 'Naalala mo na?'}{' '}
          <button type="button" className="link-btn" onClick={() => goTo(mode === 'login' ? 'create' : 'login')}>
            {mode === 'login' ? 'Gumawa ng account' : 'Mag-log in'}
          </button>
        </p>
      </form>
    </div>
  )
}
