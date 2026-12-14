// What the app shows about talking to the server: loading, can't connect,
// a save that failed, and the offer to copy a board saved in this browser.
import { BaybayinMark } from './ui'

export function LoadingScreen() {
  return (
    <div className="empty-state" role="status">
      <BaybayinMark size={40} />
      <h1>Sandali lang…</h1>
      <p>Loading your projects</p>
    </div>
  )
}

export function OfflineScreen({ reason, onRetry }) {
  return (
    <div className="empty-state" role="alert">
      <BaybayinMark size={40} />
      <h1>{reason || "Can't reach the server"}</h1>
      <p>
        Start it with <code>npm run dev</code>, then try again.
      </p>
      <button className="btn primary" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

export function SaveError({ message, onDismiss }) {
  return (
    <div className="sync-toast" role="alert">
      <span>{message}</span>
      <button className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
        ✕
      </button>
    </div>
  )
}

export function CopyLocalBoard({ board, onCopy, onSkip }) {
  const projects = board.projects.length
  const cards = board.projects.reduce((n, p) => n + Object.keys(p.cards ?? {}).length, 0)
  return (
    <section className="copy-banner" aria-label="Board saved in this browser">
      <p>
        <strong>
          This browser still has a board from before: {projects} {projects === 1 ? 'project' : 'projects'}, {cards}{' '}
          {cards === 1 ? 'card' : 'cards'}.
        </strong>{' '}
        Copy it to your account? It replaces the projects in your account.
      </p>
      <div className="copy-banner-actions">
        <button className="btn primary small" onClick={onCopy}>
          Copy to my account
        </button>
        <button className="btn ghost small" onClick={onSkip}>
          No, thanks
        </button>
      </div>
    </section>
  )
}
