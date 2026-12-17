// What the app shows about talking to the server: loading, can't connect,
// a save that failed, and the offer to copy a board saved in this browser.
import { BaybayinMark } from './ui'

export function LoadingScreen() {
  return (
    <div className="empty-state" role="status">
      <BaybayinMark size={40} />
      <h1>Sandali lang…</h1>
      <p>Nilo-load ang iyong mga proyekto</p>
    </div>
  )
}

export function OfflineScreen({ reason, onRetry }) {
  return (
    <div className="empty-state" role="alert">
      <BaybayinMark size={40} />
      <h1>{reason || 'Hindi maabot ang server'}</h1>
      <p>
        Patakbuhin ito gamit ang <code>npm run dev</code>, saka subukang muli.
      </p>
      <button className="btn primary" onClick={onRetry}>
        Subukang muli
      </button>
    </div>
  )
}

export function SaveError({ message, onDismiss }) {
  return (
    <div className="sync-toast" role="alert">
      <span>{message}</span>
      <button className="icon-btn" aria-label="Isara" title="Isara" onClick={onDismiss}>
        ✕
      </button>
    </div>
  )
}

// Good news, like joining a project: stays until dismissed
export function Notice({ message, onDismiss }) {
  return (
    <div className="sync-toast info" role="status">
      <span>{message}</span>
      <button className="icon-btn" aria-label="Isara" title="Isara" onClick={onDismiss}>
        ✕
      </button>
    </div>
  )
}

export function CopyLocalBoard({ board, onCopy, onSkip }) {
  const projects = board.projects.length
  const cards = board.projects.reduce((n, p) => n + Object.keys(p.cards ?? {}).length, 0)
  return (
    <section className="copy-banner" aria-label="Board na naka-save sa browser na ito">
      <p>
        <strong>
          May board pa mula dati ang browser na ito: {projects} proyekto, {cards} card.
        </strong>{' '}
        Kopyahin ito sa iyong account? Papalitan nito ang mga proyekto sa iyong account.
      </p>
      <div className="copy-banner-actions">
        <button className="btn primary small" onClick={onCopy}>
          Kopyahin sa aking account
        </button>
        <button className="btn ghost small" onClick={onSkip}>
          Huwag na, salamat
        </button>
      </div>
    </section>
  )
}
