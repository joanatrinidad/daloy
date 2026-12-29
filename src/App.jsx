import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { useAuth } from './auth'
import Board from './Board'
import LoginScreen from './LoginScreen'
import { AccountModal, IssueModal, MembersModal, ProjectModal } from './Modals'
import { usePageTitle } from './pageTitle'
import ProjectIcon from './ProjectIcons'
import ResetPasswordScreen from './ResetPasswordScreen'
import Scenery from './Scenery'
import { isOwner, useProjects } from './store'
import { CopyLocalBoard, LoadingScreen, Notice, OfflineScreen, SaveError } from './SyncNotices'
import { DECOR, useTheme } from './theme'
import {
  Avatar,
  BaybayinMark,
  DueChip,
  Label,
  MoonIcon,
  PeopleIcon,
  PriorityIcon,
  SearchIcon,
  SunIcon,
  TypeIcon,
  nameFor,
  personName,
  photoFor,
  priorityLabel,
  statusLabel,
} from './ui'

// What to call the person who owns a project
const ownerName = (project) => {
  const owner = project.members?.find((m) => m.role === 'owner')
  return owner ? personName(owner) : ''
}

// Theme, your account and log out, at the bottom of the sidebar
function SideFoot({ user, theme, onToggleTheme, onAccount, onLogout }) {
  const themeLabel = theme === 'dark' ? 'Lumipat sa maliwanag na tema' : 'Lumipat sa madilim na tema'
  const name = user.name || user.email
  return (
    <div className="side-foot">
      <button className="side-item" onClick={onToggleTheme} aria-label={themeLabel} title={themeLabel}>
        <span className="side-icon theme-icon">{theme === 'dark' ? <SunIcon /> : <MoonIcon />}</span>
        <span className="side-text">{theme === 'dark' ? 'Maliwanag na tema' : 'Madilim na tema'}</span>
      </button>
      <button
        className="side-item"
        title={`${user.email}: palitan ang iyong pangalan`}
        aria-label={`Iyong account (${user.email})`}
        onClick={onAccount}
      >
        <span className="side-icon">
          <Avatar name={name} photo={user.photo} size={32} />
        </span>
        <span className="side-text account-name">{name}</span>
      </button>
      <button className="side-item" aria-label={`Mag-log out (${user.email})`} title="Mag-log out" onClick={onLogout}>
        <span className="side-icon">
          <LogoutIcon />
        </span>
        <span className="side-text">Mag-log out</span>
      </button>
    </div>
  )
}

function Sidebar({ projects, activeId, dispatch, onNewProject, open, footer }) {
  return (
    <nav id="project-nav" className={`sidebar${open ? ' open' : ''}`} aria-label="Mga proyekto">
      <div className="side-head">
        <button className="icon-btn" aria-label="Gumawa ng proyekto" title="Gumawa ng proyekto" onClick={onNewProject}>
          ＋
        </button>
        <span className="side-label">Mga Proyekto</span>
      </div>
      <ul className="project-list">
        {projects.map((p) => (
          <li key={p.id}>
            <button
              className={`project-link${p.id === activeId ? ' active' : ''}`}
              aria-current={p.id === activeId ? 'page' : undefined}
              onClick={() => dispatch({ type: 'SELECT_PROJECT', id: p.id })}
              title={isOwner(p) ? p.name : `${p.name} (ibinahagi ni ${ownerName(p)})`}
            >
              <span className="project-emoji">
                <ProjectIcon icon={p.icon} size={22} />
              </span>
              <span className="project-name">{p.name}</span>
              <span className="project-key">{p.key}</span>
            </button>
          </li>
        ))}
      </ul>
      {footer}
    </nav>
  )
}

function Progress({ project }) {
  const total = Object.keys(project.cards).length
  const done = project.columns.find((c) => c.id === 'done')?.cardIds.length ?? 0
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="progress" title={`${done} sa ${total} gawain ang tapos`}>
      <span className="progress-text">
        <strong>{done}</strong> sa {total} tapos
      </span>
      <span
        className="progress-track"
        role="progressbar"
        aria-label="Mga gawaing tapos na"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span className="progress-fill" style={{ width: `${pct}%` }} />
      </span>
    </div>
  )
}

function ListView({ project, matches, onOpen, decor }) {
  const rows = project.columns.flatMap((col) =>
    col.cardIds.map((id) => ({ ...project.cards[id], status: col.id, statusTitle: statusLabel(col.id) })),
  ).filter(matches)

  if (rows.length === 0) return <p className="empty-state small">{decor.noMatch}</p>

  return (
    <div className="table-wrap">
      <table className="issue-table">
        <thead>
          <tr>
            <th className="col-type">Uri</th>
            <th>Susi</th>
            <th>Buod</th>
            <th>Katayuan</th>
            <th className="col-priority">Prayoridad</th>
            <th>Takda</th>
            <th>Nakatalaga</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} onClick={() => onOpen(c.id)}>
              <td className="col-type">
                <TypeIcon type={c.type} />
              </td>
              <td className="key">{c.key}</td>
              <td>
                <button className="link-btn" onClick={() => onOpen(c.id)}>
                  {c.title}
                </button>
                {c.labels.map((l) => (
                  <Label key={l} text={l} />
                ))}
              </td>
              <td>
                <span className={`status-pill status-${c.status}`}>{c.statusTitle}</span>
              </td>
              <td className="col-priority">
                <span className="inline">
                  <PriorityIcon priority={c.priority} /> {priorityLabel(c.priority)}
                </span>
              </td>
              <td>
                {c.dueDate ? <DueChip date={c.dueDate} done={c.status === 'done'} /> : <span className="muted">—</span>}
              </td>
              <td>
                <span className="inline">
                  <Avatar name={nameFor(project.members, c.assignee)} photo={photoFor(project.members, c.assignee)} />{' '}
                  <span className="assignee-name">
                    {nameFor(project.members, c.assignee) || <span className="muted">Walang nakatalaga</span>}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Brand({ tagline }) {
  return (
    <div className="brand">
      <BaybayinMark size={18} />
      <span className="brand-name">Daloy</span>
      <span className="brand-tag">{tagline}</span>
    </div>
  )
}

function ThemeToggle({ theme, onToggle }) {
  const label = theme === 'dark' ? 'Lumipat sa maliwanag na tema' : 'Lumipat sa madilim na tema'
  return (
    <button className="theme-toggle" onClick={onToggle} aria-label={label} title={label}>
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path
        d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8M12.5 13.5 16 10l-3.5-3.5M16 10H8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

// Everything a logged-in user sees.
// inviteToken: from an invite link (#invite=...) opened before or after
// logging in; the project is joined once the board has loaded.
// onInviteHandled: called when it has been used, so it is used only once.
// onUpdateName(name): saves the user's new name; rejects with the reason.
// onUpdatePhoto(photo): saves a new profile photo (a data: URL), goes back to
// the previous one (user.previousPhoto) or the initials icon (''), or deletes
// it (null); rejects with the reason.
function Workspace({
  user,
  theme,
  toggleTheme,
  onLogout,
  onSessionEnded,
  onUpdateName,
  onUpdatePhoto,
  inviteToken = null,
  onInviteHandled = () => {},
}) {
  const [state, dispatch, sync] = useProjects({ onSessionEnded })
  const [logoutError, setLogoutError] = useState(null)
  const [inviteError, setInviteError] = useState(null)
  const [notice, setNotice] = useState(null)

  // Join the project of an invite link. The ref keeps React's development
  // double run of effects from using the link twice.
  const usedInvite = useRef(null)
  const acceptInvite = sync.members.accept
  useEffect(() => {
    if (!inviteToken || sync.status !== 'ready' || usedInvite.current === inviteToken) return
    usedInvite.current = inviteToken
    onInviteHandled()
    acceptInvite(inviteToken).then(
      () => setNotice('Sumali ka na sa proyekto. Nandito na ito sa iyong mga proyekto.'),
      (err) => setInviteError(`Hindi nakasali sa proyekto: ${err.message}`),
    )
  }, [inviteToken, sync.status, acceptInvite, onInviteHandled])
  const decor = DECOR[theme]
  const [view, setView] = useState('board')
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState([])
  // modal: null | { kind: 'issue', cardId?, status? } | { kind: 'project', editing: bool }
  const [modal, setModal] = useState(null)
  // Phones only: the project drawer and the collapsible search row
  const [drawer, setDrawer] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchRef = useRef(null)

  useEffect(() => {
    if (!drawer) return
    const onKey = (e) => e.key === 'Escape' && setDrawer(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer])

  const project = state.projects.find((p) => p.id === state.activeId) ?? null
  usePageTitle(project?.name ?? 'Mga Proyekto')

  const assignees = useMemo(() => {
    if (!project) return []
    return [...new Set(Object.values(project.cards).map((c) => c.assignee).filter(Boolean))].sort()
  }, [project])

  // Who cards in the open project can be assigned to, and how to invite
  // someone new (owner only)
  const members = project?.members ?? []
  const owner = isOwner(project)
  const invite = owner ? (email, name) => sync.members.invite(project.id, email, name) : undefined

  // Saves the user's name, then loads the board again so it shows everywhere
  const renameMe = async (name) => {
    await onUpdateName(name)
    await sync.refresh()
  }

  // For the comments in the card window. The same functions while the same
  // project is open, so the comments are fetched once per card opened.
  const projectId = project?.id
  const commentStore = sync.comments
  const commentActions = useMemo(
    () =>
      projectId && {
        list: (cardId) => commentStore.list(projectId, cardId),
        add: (cardId, body) => commentStore.add(projectId, cardId, body),
        edit: (commentId, body) => commentStore.edit(commentId, body),
        remove: (cardId, commentId) => commentStore.remove(projectId, cardId, commentId),
      },
    [projectId, commentStore],
  )

  const memberActions = project && {
    invite: (email, name) => sync.members.invite(project.id, email, name),
    rename: (memberId, name) => sync.members.rename(project.id, memberId, name),
    renameMe,
    resend: (memberId) => sync.members.resend(project.id, memberId),
    remove: (memberId) => sync.members.remove(project.id, memberId),
    leave: async (memberId) => {
      await sync.members.leave(project.id, memberId)
      setModal(null)
    },
  }

  const q = query.trim().toLowerCase()
  const filtered = Boolean(q) || people.length > 0
  const matches = (card) =>
    (!q || card.title.toLowerCase().includes(q) || card.key.toLowerCase().includes(q)) &&
    (people.length === 0 || people.includes(card.assignee || ''))

  const searching = searchOpen || filtered

  const clearFilters = () => {
    setQuery('')
    setPeople([])
  }

  const selectProject = (action) => {
    clearFilters()
    setSearchOpen(false)
    setDrawer(false)
    dispatch(action)
  }

  const toggleSearch = () => {
    if (searching) {
      clearFilters()
      setSearchOpen(false)
    } else {
      setSearchOpen(true)
      requestAnimationFrame(() => searchRef.current?.focus())
    }
  }

  const togglePerson = (name) =>
    setPeople((ps) => (ps.includes(name) ? ps.filter((p) => p !== name) : [...ps, name]))

  const statusOf = (cardId) => project.columns.find((c) => c.cardIds.includes(cardId))?.id

  const logout = async () => {
    setLogoutError(null)
    try {
      await onLogout()
    } catch (err) {
      setLogoutError(`Hindi maka-log out: ${err.message}`)
    }
  }

  const copyBanner = sync.status === 'ready' && sync.localBoard && (
    <CopyLocalBoard board={sync.localBoard} onCopy={sync.copyLocalBoard} onSkip={sync.skipLocalBoard} />
  )

  return (
    <div className="app">
      <Scenery />
      <header className="topbar">
        <button
          className="icon-btn menu-btn"
          aria-label={drawer ? 'Isara ang mga proyekto' : 'Buksan ang mga proyekto'}
          aria-expanded={drawer}
          aria-controls="project-nav"
          onClick={() => setDrawer((d) => !d)}
        >
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path
              d={drawer ? 'M5 5l10 10M15 5L5 15' : 'M3 5.5h14M3 10h14M3 14.5h14'}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </button>
        <Brand tagline={decor.tagline} />
        <span className="spacer" />
        <button
          className="btn primary"
          disabled={!project || sync.status !== 'ready'}
          aria-label="Bagong gawain"
          title="Bagong gawain"
          onClick={() => setModal({ kind: 'issue', status: 'todo' })}
        >
          <span aria-hidden="true">+</span>
          <span className="btn-label"> Bagong gawain</span>
        </button>
      </header>

      <Sidebar
        projects={state.projects}
        activeId={state.activeId}
        dispatch={selectProject}
        open={drawer}
        onNewProject={() => {
          setDrawer(false)
          setModal({ kind: 'project', editing: false })
        }}
        footer={
          <SideFoot
            user={user}
            theme={theme}
            onToggleTheme={toggleTheme}
            onAccount={() => {
              setDrawer(false)
              setModal({ kind: 'account' })
            }}
            onLogout={logout}
          />
        }
      />
      {drawer && <div className="drawer-backdrop" aria-hidden="true" onClick={() => setDrawer(false)} />}

      <main className="content">
        {sync.status === 'loading' ? (
          <LoadingScreen />
        ) : sync.status === 'offline' ? (
          <OfflineScreen reason={sync.offlineReason} onRetry={sync.retry} />
        ) : !project ? (
          <>
            {copyBanner}
            <div className="empty-state">
              <BaybayinMark size={40} />
              <h1>Wala pang proyekto</h1>
              <p>Gumawa ng unang proyekto at hayaang dumaloy ang mga gawain.</p>
              <button className="btn primary" onClick={() => setModal({ kind: 'project', editing: false })}>
                Gumawa ng proyekto
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={`project-bar${searching ? ' searching' : ''}`}>
              <div className="project-head">
                <span className="project-tile" aria-hidden="true">
                  <ProjectIcon icon={project.icon} />
                </span>
                <div className="project-title">
                  <p className="crumbs">
                    Mga Proyekto / {project.key}
                    {!owner && ` · ibinahagi ni ${ownerName(project)}`}
                  </p>
                  <h1>{project.name}</h1>
                </div>
              </div>

              <div className="tabs" role="tablist" aria-label="Pagtingin">
                {[
                  ['board', 'Board'],
                  ['list', 'Listahan'],
                ].map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>
                    {label}
                  </button>
                ))}
              </div>

              <Progress project={project} />

              <button
                className="icon-btn search-toggle"
                aria-label={searching ? 'Isara ang paghahanap at alisin ang mga filter' : 'Maghanap at mag-filter'}
                title={searching ? 'Isara ang paghahanap' : 'Maghanap at mag-filter'}
                aria-expanded={searching}
                onClick={toggleSearch}
              >
                {searching ? '✕' : <SearchIcon />}
              </button>

              <div className="toolbar">
                <label className="search">
                  <span aria-hidden="true">
                    <SearchIcon />
                  </span>
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Maghanap sa ${project.key}…`}
                    aria-label="Maghanap ng gawain"
                  />
                </label>
                {assignees.length > 0 && (
                  <div className="people" role="group" aria-label="I-filter ayon sa nakatalaga">
                    {assignees.map((a) => (
                      <button
                        key={a}
                        className="person"
                        aria-pressed={people.includes(a)}
                        title={nameFor(members, a)}
                        onClick={() => togglePerson(a)}
                      >
                        <Avatar name={nameFor(members, a)} photo={photoFor(members, a)} size={30} active={people.includes(a)} />
                      </button>
                    ))}
                    <button
                      className="person"
                      aria-pressed={people.includes('')}
                      title="Walang nakatalaga"
                      onClick={() => togglePerson('')}
                    >
                      <Avatar name="" size={30} />
                    </button>
                  </div>
                )}
                {filtered && (
                  <button className="btn ghost small clear-filters" onClick={clearFilters}>
                    Alisin ang mga filter
                  </button>
                )}
                <button
                  className="btn ghost small members-btn"
                  aria-label={`Mga miyembro (${members.length})`}
                  title="Mga miyembro"
                  onClick={() => setModal({ kind: 'members' })}
                >
                  <PeopleIcon /> <span aria-hidden="true">{members.length}</span>
                </button>
                {owner && (
                  <button
                    className="icon-btn settings-btn"
                    aria-label="Mga setting ng proyekto"
                    title="Mga setting ng proyekto"
                    onClick={() => setModal({ kind: 'project', editing: true })}
                  >
                    ⋯
                  </button>
                )}
              </div>
            </div>

            {copyBanner}

            {view === 'board' ? (
              <Board
                project={project}
                matches={matches}
                filtered={filtered}
                dispatch={dispatch}
                decor={decor}
                people={members}
                onInvite={invite}
                onOpen={(id) => setModal({ kind: 'issue', cardId: id })}
              />
            ) : (
              <ListView project={project} matches={matches} decor={decor} onOpen={(id) => setModal({ kind: 'issue', cardId: id })} />
            )}
          </>
        )}
      </main>

      {sync.error && <SaveError message={sync.error} onDismiss={sync.clearError} />}
      {logoutError && <SaveError message={logoutError} onDismiss={() => setLogoutError(null)} />}
      {inviteError && <SaveError message={inviteError} onDismiss={() => setInviteError(null)} />}
      {notice && !inviteError && <Notice message={notice} onDismiss={() => setNotice(null)} />}

      {modal?.kind === 'members' && project && (
        <MembersModal project={project} me={user.email} actions={memberActions} onClose={() => setModal(null)} />
      )}

      {modal?.kind === 'account' && (
        <AccountModal user={user} onSave={renameMe} onSavePhoto={onUpdatePhoto} onClose={() => setModal(null)} />
      )}

      {modal?.kind === 'issue' && project && (
        <IssueModal
          key={modal.cardId ?? 'new'}
          project={project}
          card={modal.cardId ? project.cards[modal.cardId] : null}
          status={modal.cardId ? statusOf(modal.cardId) : modal.status}
          people={members}
          canInvite={owner}
          onInvite={invite}
          comments={{ actions: commentActions, me: user.email, canModerate: owner }}
          onClose={() => setModal(null)}
          onSave={({ status, ...fields }) => {
            if (modal.cardId) dispatch({ type: 'UPDATE_CARD', id: modal.cardId, patch: { ...fields, status } })
            else dispatch({ type: 'ADD_CARD', columnId: status, fields })
            setModal(null)
          }}
          onDelete={() => {
            dispatch({ type: 'DELETE_CARD', id: modal.cardId })
            setModal(null)
          }}
        />
      )}

      {modal?.kind === 'project' && (
        <ProjectModal
          project={modal.editing ? project : null}
          // Keys only need to differ from the user's own projects' keys
          takenKeys={state.projects.filter(isOwner).map((p) => p.key)}
          onClose={() => setModal(null)}
          onSave={(fields) => {
            if (modal.editing) dispatch({ type: 'UPDATE_PROJECT', id: project.id, patch: fields })
            else selectProject({ type: 'CREATE_PROJECT', project: { ...fields, ownerEmail: user.email, ownerName: user.name } })
            setModal(null)
          }}
          onDelete={() => {
            selectProject({ type: 'DELETE_PROJECT', id: project.id })
            setModal(null)
          }}
        />
      )}
    </div>
  )
}

// The token of an emailed link, or null: a "forgot password" link
// (http://localhost:5173/#reset=...) or a project invite (#invite=...).
// After the #, so the browser never sends it to any server.
function readLinkToken(kind) {
  const [, found, token] = /^#(reset|invite)=([\w-]+)$/.exec(window.location.hash) ?? []
  return found === kind ? token : null
}

// Shows the board to a logged-in user, and the login screen to everyone else.
// Opened from a reset link, it first asks for the new password. Opened from
// an invite link, it joins the project once logged in.
export default function App() {
  const [theme, toggleTheme] = useTheme()
  const auth = useAuth()
  const [resetToken, setResetToken] = useState(() => readLinkToken('reset'))
  const [inviteToken, setInviteToken] = useState(() => readLinkToken('invite'))
  // What the invite link is for ({ email, projectName, invitedBy }), shown on
  // the login screen, or { problem } when the link no longer works
  const [invite, setInvite] = useState(null)
  const [loginMode, setLoginMode] = useState('login')

  // A link pasted into a tab that already shows Daloy only changes the part
  // after the #, which doesn't reload the page: notice it anyway
  useEffect(() => {
    const onHashChange = () => {
      const reset = readLinkToken('reset')
      const invited = readLinkToken('invite')
      if (reset) setResetToken(reset)
      if (invited) {
        setInvite(null)
        setInviteToken(invited)
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Takes the token out of the address bar, so it isn't kept in the browser
  // history or copied along with the address
  useEffect(() => {
    if (resetToken || inviteToken) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [resetToken, inviteToken])

  // Not logged in yet: find out who the invite is for, to say so on the
  // login screen
  const signedOut = auth.status === 'signedOut'
  useEffect(() => {
    if (!inviteToken || !signedOut) return
    let current = true
    api.checkInvite(inviteToken).then(
      (info) => current && setInvite(info),
      (err) => {
        if (!current) return
        setInvite({ problem: err.message })
        setInviteToken(null)
      },
    )
    return () => {
      current = false
    }
  }, [inviteToken, signedOut])

  const inviteHandled = useCallback(() => {
    setInviteToken(null)
    setInvite(null)
  }, [])

  const resetPassword = async (password) => {
    await auth.resetPassword(resetToken, password)
    setResetToken(null)
  }

  const requestNewLink = () => {
    setResetToken(null)
    setLoginMode('forgot')
  }

  if (auth.status === 'signedIn' && !resetToken) {
    return (
      <Workspace
        // A new key per user starts the board fresh, so nothing of one
        // account is left on screen for the next
        key={auth.user.id}
        user={auth.user}
        theme={theme}
        toggleTheme={toggleTheme}
        onLogout={auth.logout}
        onSessionEnded={auth.sessionEnded}
        onUpdateName={auth.updateName}
        onUpdatePhoto={auth.updatePhoto}
        inviteToken={inviteToken}
        onInviteHandled={inviteHandled}
      />
    )
  }

  return (
    <div className="app auth-page">
      <Scenery />
      <header className="topbar">
        <Brand tagline={DECOR[theme].tagline} />
        <span className="spacer" />
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </header>
      <main className="content">
        {auth.status === 'checking' ? (
          <LoadingScreen />
        ) : auth.status === 'offline' ? (
          <OfflineScreen reason={auth.offlineReason} onRetry={auth.retry} />
        ) : resetToken ? (
          <ResetPasswordScreen onReset={resetPassword} onRequestNew={requestNewLink} />
        ) : (
          <LoginScreen
            // Starts over with the invited email filled in once it is known
            key={invite?.email ?? 'login'}
            notice={auth.notice}
            invite={invite}
            initialMode={loginMode}
            onLogin={auth.login}
            onRegister={auth.register}
            onForgot={auth.forgotPassword}
          />
        )}
      </main>
    </div>
  )
}
