// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../api'
import { ACTIVE_KEY, MOVED_KEY, readLocalBoard, reducer, useProjects } from '../store'
import { candy, deferred, midnight } from './fixtures'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal()
  const fn = () => vi.fn().mockResolvedValue(null)
  return {
    ...actual,
    api: {
      listProjects: fn(),
      createProject: fn(),
      updateProject: fn(),
      deleteProject: fn(),
      saveColumns: fn(),
      createCard: fn(),
      updateCard: fn(),
      deleteCard: fn(),
      importProjects: fn(),
      inviteMember: fn(),
      renameMember: fn(),
      resendInvite: fn(),
      removeMember: fn(),
      acceptInvite: fn(),
      listComments: fn(),
      addComment: fn(),
      editComment: fn(),
      deleteComment: fn(),
    },
  }
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

beforeEach(() => {
  // Start every server call from its default again, so what one test sets up
  // doesn't leak into the next
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(null)
  localStorage.clear()
  api.listProjects.mockResolvedValue([midnight(), candy()])
})

// Renders the hook and waits for the first load to finish
async function setup() {
  const hook = renderHook(() => useProjects())
  await waitFor(() => expect(hook.result.current[2].status).not.toBe('loading'))
  return {
    state: () => hook.result.current[0],
    dispatch: (action) => act(() => hook.result.current[1](action)),
    sync: () => hook.result.current[2],
    active: () => hook.result.current[0].projects.find((p) => p.id === hook.result.current[0].activeId),
  }
}

// Lets queued requests and their follow-ups run
const settle = () => act(async () => {})

describe('loading', () => {
  it('shows the loading state, then the projects from the server', async () => {
    const hook = renderHook(() => useProjects())
    expect(hook.result.current[2].status).toBe('loading')
    await waitFor(() => expect(hook.result.current[2].status).toBe('ready'))
    expect(hook.result.current[0].projects.map((p) => p.key)).toEqual(['MID', 'CC'])
    expect(hook.result.current[0].activeId).toBe('p-mid')
  })

  it('opens the project that was open last time', async () => {
    localStorage.setItem(ACTIVE_KEY, 'p-cc')
    const { state } = await setup()
    expect(state().activeId).toBe('p-cc')
  })

  it('opens the first project when the remembered one is gone', async () => {
    localStorage.setItem(ACTIVE_KEY, 'p-deleted')
    const { state } = await setup()
    expect(state().activeId).toBe('p-mid')
  })

  it('has no open project when the server has none', async () => {
    api.listProjects.mockResolvedValue([])
    const { state, sync } = await setup()
    expect(sync().status).toBe('ready')
    expect(state()).toEqual({ projects: [], activeId: null })
  })

  it('goes offline with the reason when the server cannot be reached, and retry loads again', async () => {
    api.listProjects.mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    const { sync, state } = await setup()
    expect(sync()).toMatchObject({ status: 'offline', offlineReason: "Hindi maabot ang server", error: null })

    await act(() => sync().retry())
    expect(sync().status).toBe('ready')
    expect(state().projects).toHaveLength(2)
  })
})

describe('saving changes', () => {
  it('shows a new card at once, sends it, then takes the key the server gave', async () => {
    const created = deferred()
    api.createCard.mockReturnValue(created.promise)
    const { dispatch, active } = await setup()

    dispatch({ type: 'ADD_CARD', columnId: 'doing', fields: { title: 'New one', assignee: 'mika@example.com' } })
    const id = active().columns[1].cardIds.at(-1)
    expect(id).toMatch(UUID)
    expect(active().cards[id]).toMatchObject({ title: 'New one', key: 'MID-4' })
    await settle()
    expect(api.createCard).toHaveBeenCalledWith('p-mid', { title: 'New one', assignee: 'mika@example.com', id, status: 'doing' })

    await act(async () => created.resolve({ ...active().cards[id], key: 'MID-5', status: 'doing' }))
    expect(active().cards[id].key).toBe('MID-5')
    expect(active().cards[id]).not.toHaveProperty('status')
  })

  it('gives a new project the same id on screen and on the server', async () => {
    const { dispatch, state } = await setup()
    dispatch({ type: 'CREATE_PROJECT', project: { name: 'Garden', key: 'GAR', icon: 'palm' } })
    const made = state().projects.at(-1)
    expect(made.id).toMatch(UUID)
    expect(state().activeId).toBe(made.id)
    await settle()
    expect(api.createProject).toHaveBeenCalledWith({ id: made.id, name: 'Garden', key: 'GAR', icon: 'palm' })
  })

  it.each([
    [{ type: 'UPDATE_CARD', id: 'c1', patch: { title: 'Renamed', status: 'done' } }, 'updateCard', ['c1', { title: 'Renamed', status: 'done' }]],
    [{ type: 'DELETE_CARD', id: 'c2' }, 'deleteCard', ['c2']],
    [{ type: 'UPDATE_PROJECT', id: 'p-mid', patch: { name: 'Night' } }, 'updateProject', ['p-mid', { name: 'Night' }]],
    [{ type: 'DELETE_PROJECT', id: 'p-cc' }, 'deleteProject', ['p-cc']],
  ])('sends $type', async (action, fn, args) => {
    const { dispatch } = await setup()
    dispatch(action)
    await settle()
    expect(api[fn]).toHaveBeenCalledWith(...args)
  })

  it('moves an edited card to its new column on screen right away', async () => {
    const { dispatch, active } = await setup()
    dispatch({ type: 'UPDATE_CARD', id: 'c1', patch: { status: 'done' } })
    expect(active().columns.map((c) => c.cardIds)).toEqual([['c2'], ['c3'], [], ['c1']])
  })

  it('keeps drag moves on screen only, and saves the final order once the drag ends', async () => {
    const { dispatch, active } = await setup()
    dispatch({ type: 'MOVE_OVER', activeId: 'c1', overId: 'doing' })
    dispatch({ type: 'REORDER', activeId: 'c1', overId: 'c3' })
    await settle()
    expect(api.saveColumns).not.toHaveBeenCalled()

    dispatch({ type: 'DRAG_END' })
    await settle()
    expect(api.saveColumns).toHaveBeenCalledOnce()
    // Dropped on the column (goes to the bottom), then moved above c3
    expect(api.saveColumns).toHaveBeenCalledWith('p-mid', [
      { id: 'todo', cardIds: ['c2'] },
      { id: 'doing', cardIds: ['c1', 'c3'] },
      { id: 'review', cardIds: [] },
      { id: 'done', cardIds: [] },
    ])
    expect(active().columns[1].cardIds).toEqual(['c1', 'c3'])
  })

  it('switches projects without asking the server, and remembers the choice', async () => {
    const { dispatch, state } = await setup()
    dispatch({ type: 'SELECT_PROJECT', id: 'p-cc' })
    expect(state().activeId).toBe('p-cc')
    expect(localStorage.getItem(ACTIVE_KEY)).toBe('p-cc')
    expect(Object.values(api).filter((f) => f !== api.listProjects).every((f) => f.mock.calls.length === 0)).toBe(true)
  })

  it('sends changes one at a time, in the order they were made', async () => {
    const first = deferred()
    api.createCard.mockReturnValue(first.promise)
    const { dispatch, active } = await setup()

    dispatch({ type: 'ADD_CARD', columnId: 'todo', fields: { title: 'A' } })
    const id = active().columns[0].cardIds.at(-1)
    dispatch({ type: 'UPDATE_CARD', id, patch: { title: 'A2' } })
    await settle()
    expect(api.updateCard).not.toHaveBeenCalled()

    await act(async () => first.resolve({ ...active().cards[id], status: 'todo' }))
    expect(api.updateCard).toHaveBeenCalledWith(id, { title: 'A2' })
  })
})

describe('when a save fails', () => {
  it('shows why, reloads the saved board, and drops the changes queued after it', async () => {
    const failing = deferred()
    api.updateCard.mockReturnValueOnce(failing.promise)
    const { dispatch, sync, active } = await setup()

    dispatch({ type: 'UPDATE_CARD', id: 'c1', patch: { title: 'Lost' } })
    dispatch({ type: 'DELETE_CARD', id: 'c2' })
    expect(active().cards.c1.title).toBe('Lost')

    await act(async () => failing.reject(new ApiError(404, 'Hindi nahanap ang card')))
    await settle()

    expect(sync().error).toBe('Hindi na-save ang iyong pagbabago: Hindi nahanap ang card. Ipinapakita na ngayon ng board ang naka-save.')
    expect(api.listProjects).toHaveBeenCalledTimes(2)
    expect(active().cards.c1.title).toBe('Design the onboarding screens')
    expect(active().cards.c2).toBeDefined()
    expect(api.deleteCard).not.toHaveBeenCalled()
    expect(sync().status).toBe('ready')

    act(() => sync().clearError())
    expect(sync().error).toBeNull()
  })

  it('keeps sending changes made after the reload', async () => {
    api.deleteCard.mockRejectedValueOnce(new ApiError(404, 'Hindi nahanap ang card'))
    const { dispatch } = await setup()
    dispatch({ type: 'DELETE_CARD', id: 'c2' })
    await settle()
    dispatch({ type: 'DELETE_CARD', id: 'c3' })
    await settle()
    expect(api.deleteCard).toHaveBeenLastCalledWith('c3')
  })

  it('goes offline without a save error when the server is down', async () => {
    api.deleteCard.mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    api.listProjects.mockResolvedValueOnce([midnight()]).mockRejectedValueOnce(new ApiError(0, "Hindi maabot ang server"))
    const { dispatch, sync } = await setup()
    dispatch({ type: 'DELETE_CARD', id: 'c2' })
    await settle()
    expect(sync()).toMatchObject({ status: 'offline', error: null })
  })
})

describe('when the session ends', () => {
  const ended = () => new ApiError(401, 'Mag-log in muna')

  it('hands over to the login screen if the first load is refused', async () => {
    api.listProjects.mockRejectedValueOnce(ended())
    const onSessionEnded = vi.fn()
    const hook = renderHook(() => useProjects({ onSessionEnded }))
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledOnce())
    expect(hook.result.current[2]).toMatchObject({ status: 'loading', error: null })
  })

  it('hands over without an error or a reload when a save is refused, and drops later saves', async () => {
    const refused = deferred()
    api.deleteCard.mockReturnValueOnce(refused.promise)
    const onSessionEnded = vi.fn()
    const hook = renderHook(() => useProjects({ onSessionEnded }))
    await waitFor(() => expect(hook.result.current[2].status).toBe('ready'))

    act(() => hook.result.current[1]({ type: 'DELETE_CARD', id: 'c2' }))
    act(() => hook.result.current[1]({ type: 'DELETE_CARD', id: 'c3' }))
    await act(async () => refused.reject(ended()))
    await settle()

    expect(onSessionEnded).toHaveBeenCalledOnce()
    expect(hook.result.current[2].error).toBeNull()
    expect(api.listProjects).toHaveBeenCalledOnce()
    expect(api.deleteCard).toHaveBeenCalledOnce()
  })

  it('calls the latest onSessionEnded the parent passed', async () => {
    api.deleteCard.mockRejectedValueOnce(ended())
    const first = vi.fn()
    const second = vi.fn()
    const hook = renderHook(({ cb }) => useProjects({ onSessionEnded: cb }), { initialProps: { cb: first } })
    await waitFor(() => expect(hook.result.current[2].status).toBe('ready'))
    hook.rerender({ cb: second })

    act(() => hook.result.current[1]({ type: 'DELETE_CARD', id: 'c2' }))
    await settle()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })
})

describe('a board saved in this browser', () => {
  const saved = () => ({ activeId: 'p-cc', projects: [candy()] })

  it('is offered for copying', async () => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify(saved()))
    const { sync } = await setup()
    expect(sync().localBoard).toEqual(saved())
  })

  it('is copied to the account, its first project opened, and not offered again', async () => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify(saved()))
    // The server answers with the copies, under new ids
    api.importProjects.mockResolvedValue([{ ...candy(), id: 'p-copy' }])
    const { sync, state } = await setup()

    await act(() => sync().copyLocalBoard())
    expect(api.importProjects).toHaveBeenCalledWith(saved().projects)
    expect(state().projects.map((p) => p.id)).toEqual(['p-copy'])
    expect(state().activeId).toBe('p-copy')
    expect(sync().localBoard).toBeNull()
    expect(localStorage.getItem(MOVED_KEY)).not.toBeNull()
    // The old copy stays in the browser, just in case
    expect(localStorage.getItem('daloy-projects-v1')).not.toBeNull()
  })

  it('stays on offer when copying fails', async () => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify(saved()))
    api.importProjects.mockRejectedValue(new ApiError(400, 'Project "Candy Club": priority must be one of: high'))
    const { sync } = await setup()

    await act(() => sync().copyLocalBoard())
    expect(sync().error).toBe(
      'Hindi nakopya ang board mula sa browser na ito: Project "Candy Club": priority must be one of: high. Ipinapakita na ngayon ng board ang naka-save.',
    )
    expect(sync().localBoard).toEqual(saved())
    expect(localStorage.getItem(MOVED_KEY)).toBeNull()
  })

  it('is not offered again after choosing to keep the server board', async () => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify(saved()))
    const { sync } = await setup()
    act(() => sync().skipLocalBoard())
    expect(sync().localBoard).toBeNull()
    expect(api.importProjects).not.toHaveBeenCalled()
    expect(readLocalBoard()).toBeNull()
  })
})

describe('readLocalBoard', () => {
  it('finds nothing in an empty browser', () => {
    expect(readLocalBoard()).toBeNull()
  })

  it('reads the board saved under the old app name and swaps emojis for icons', () => {
    const p = { ...candy(), emoji: '🌴' }
    delete p.icon
    localStorage.setItem('kanban-projects-v1', JSON.stringify({ projects: [p] }))
    const board = readLocalBoard()
    expect(board.projects[0].icon).toBe('palm')
    expect(board.projects[0]).not.toHaveProperty('emoji')
    expect(board.activeId).toBeNull()
  })

  it('turns a single-board save from the first version into a project', () => {
    localStorage.setItem(
      'kanban-board-v1',
      JSON.stringify({
        columns: [
          { id: 'todo', cardIds: ['a'] },
          { id: 'done', cardIds: ['b', 'missing'] },
        ],
        cards: { a: { title: 'First' }, b: { title: 'Second' } },
      }),
    )
    const { projects, activeId } = readLocalBoard()
    expect(projects).toHaveLength(1)
    expect(activeId).toBe(projects[0].id)
    const p = projects[0]
    expect(p).toMatchObject({ name: 'My Board', key: 'MB', nextNum: 3 })
    expect(p.columns.map((c) => c.cardIds.map((id) => p.cards[id].title))).toEqual([['First'], [], [], ['Second']])
    expect(Object.keys(p.cards).every((id) => UUID.test(id))).toBe(true)
  })

  it('ignores an empty or unreadable save', () => {
    localStorage.setItem('daloy-projects-v1', JSON.stringify({ projects: [] }))
    expect(readLocalBoard()).toBeNull()
    localStorage.setItem('daloy-projects-v1', '{oops')
    expect(readLocalBoard()).toBeNull()
  })
})

describe('reducer', () => {
  const base = () => ({ projects: [midnight(), candy()], activeId: 'p-mid' })

  it('LOADED keeps the open project if it still exists, else opens the first', () => {
    expect(reducer({ ...base(), activeId: 'p-cc' }, { type: 'LOADED', projects: [midnight(), candy()] }).activeId).toBe('p-cc')
    expect(reducer({ ...base(), activeId: 'p-cc' }, { type: 'LOADED', projects: [midnight()] }).activeId).toBe('p-mid')
    expect(reducer(base(), { type: 'LOADED', projects: [midnight(), candy()], activeId: 'p-cc' }).activeId).toBe('p-cc')
  })

  it('CARD_SAVED only touches a card that is still there', () => {
    const state = base()
    const gone = reducer(state, { type: 'CARD_SAVED', projectId: 'p-mid', card: { id: 'nope', key: 'MID-9' } })
    expect(gone.projects[0]).toBe(state.projects[0])
  })

  it('DRAG_END changes nothing', () => {
    const state = base()
    expect(reducer(state, { type: 'DRAG_END' })).toBe(state)
  })

  it('UPDATE_CARD ignores a card that is gone', () => {
    const state = base()
    const next = reducer(state, { type: 'UPDATE_CARD', id: 'nope', patch: { title: 'X' } })
    expect(next.projects[0]).toBe(state.projects[0])
  })

  it('CREATE_PROJECT makes the user its owner and only member', () => {
    const next = reducer(base(), { type: 'CREATE_PROJECT', project: { id: 'p-new', name: 'G', key: 'G', icon: 'palm', ownerEmail: 'joana@example.com' } })
    expect(next.projects.at(-1)).toMatchObject({
      role: 'owner',
      members: [{ id: null, email: 'joana@example.com', role: 'owner', status: 'joined' }],
    })
  })

  it("MEMBER_REMOVED drops the member and unassigns their cards in that project only", () => {
    const state = base()
    state.projects[0].cards.c2.assignee = 'mika@example.com'
    const next = reducer(state, { type: 'MEMBER_REMOVED', projectId: 'p-mid', memberId: 'm-mika' })
    expect(next.projects[0].members.map((m) => m.email)).toEqual(['joana@example.com', 'lea@example.com'])
    expect(next.projects[0].cards.c2.assignee).toBe('')
    expect(next.projects[0].cards.c1.assignee).toBe('joana@example.com')
    expect(next.projects[1]).toBe(state.projects[1])
  })

  it('COMMENT_COUNT sets or changes the count of one card, never below zero', () => {
    const counted = reducer(base(), { type: 'COMMENT_COUNT', projectId: 'p-mid', cardId: 'c2', count: 3 })
    expect(counted.projects[0].cards.c2.commentCount).toBe(3)
    expect(counted.projects[0].cards.c1.commentCount).toBeUndefined()
    const added = reducer(counted, { type: 'COMMENT_COUNT', projectId: 'p-mid', cardId: 'c2', change: 1 })
    expect(added.projects[0].cards.c2.commentCount).toBe(4)
    // A card from before counts were sent starts at 0
    const removed = reducer(base(), { type: 'COMMENT_COUNT', projectId: 'p-mid', cardId: 'c1', change: -1 })
    expect(removed.projects[0].cards.c1.commentCount).toBe(0)
  })

  it('COMMENT_COUNT ignores a card that is gone or in another project', () => {
    const state = base()
    const next = reducer(state, { type: 'COMMENT_COUNT', projectId: 'p-cc', cardId: 'c2', count: 3 })
    expect(next.projects).toEqual(state.projects)
  })

  it('LEFT_PROJECT removes the project and opens another', () => {
    expect(reducer(base(), { type: 'LEFT_PROJECT', projectId: 'p-mid' })).toMatchObject({ activeId: 'p-cc', projects: [{ id: 'p-cc' }] })
  })
})

describe('project members', () => {
  it('invites, then shows the members the server sent back', async () => {
    const after = midnight()
    after.members.push({ id: 'm-new', email: 'new@example.com', role: 'member', status: 'pending' })
    api.inviteMember.mockResolvedValue(after)
    const { sync, active } = await setup()
    await act(() => sync().members.invite('p-mid', 'new@example.com', 'Ana'))
    expect(api.inviteMember).toHaveBeenCalledWith('p-mid', 'new@example.com', 'Ana')
    expect(active().members.map((m) => m.email)).toContain('new@example.com')
  })

  it("throws the server's reason, without a save error or a reload", async () => {
    api.inviteMember.mockRejectedValue(new ApiError(409, 'Naimbitahan na si lea@example.com'))
    const { sync } = await setup()
    await act(() => expect(sync().members.invite('p-mid', 'lea@example.com')).rejects.toThrow('Naimbitahan na'))
    expect(sync().error).toBeNull()
    expect(api.listProjects).toHaveBeenCalledOnce()
  })

  it('waits for changes already being saved before inviting', async () => {
    const saving = deferred()
    api.updateCard.mockReturnValue(saving.promise)
    api.inviteMember.mockResolvedValue(midnight())
    const { dispatch, sync } = await setup()
    dispatch({ type: 'UPDATE_CARD', id: 'c1', patch: { title: 'X' } })
    let invited
    act(() => {
      invited = sync().members.invite('p-mid', 'new@example.com')
    })
    await settle()
    expect(api.inviteMember).not.toHaveBeenCalled()
    await act(async () => saving.resolve({}))
    await act(() => invited)
    expect(api.inviteMember).toHaveBeenCalledOnce()
  })

  it('renames someone who has not joined, and reloads the board on refresh', async () => {
    const after = midnight()
    after.members[2].name = 'Lea Reyes'
    api.renameMember.mockResolvedValue(after)
    const { sync, active } = await setup()
    await act(() => sync().members.rename('p-mid', 'm-lea', 'Lea Reyes'))
    expect(api.renameMember).toHaveBeenCalledWith('p-mid', 'm-lea', 'Lea Reyes')
    expect(active().members[2].name).toBe('Lea Reyes')

    api.listProjects.mockResolvedValue([candy()])
    await act(() => sync().refresh())
    expect(active().id).toBe('p-cc')
  })

  it('removes someone, and leaves a project', async () => {
    const { sync, state } = await setup()
    await act(() => sync().members.remove('p-mid', 'm-lea'))
    expect(api.removeMember).toHaveBeenCalledWith('p-mid', 'm-lea')
    expect(state().projects[0].members.map((m) => m.email)).not.toContain('lea@example.com')

    await act(() => sync().members.leave('p-cc', 'm-me'))
    expect(state().projects.map((p) => p.id)).toEqual(['p-mid'])
  })

  it('accepts an invite, then loads the board again with the joined project open', async () => {
    const shared = { ...candy(), id: 'p-shared', role: 'member' }
    api.acceptInvite.mockResolvedValue({ projectId: 'p-shared' })
    const { sync, state } = await setup()
    api.listProjects.mockResolvedValue([midnight(), candy(), shared])
    await act(() => sync().members.accept('t'.repeat(43)))
    expect(api.acceptInvite).toHaveBeenCalledWith('t'.repeat(43))
    expect(state().activeId).toBe('p-shared')
  })
})

describe('comments', () => {
  const comment = (id, body) => ({ id, cardId: 'c2', body, createdAt: '2026-12-18T07:00:00.000Z', editedAt: null, author: { email: 'mika@example.com', name: '' } })

  it('lists a card\'s comments and puts their number on the card', async () => {
    api.listComments.mockResolvedValue([comment('k1', 'Isa'), comment('k2', 'Dalawa')])
    const { sync, active } = await setup()
    let list
    await act(async () => {
      list = await sync().comments.list('p-mid', 'c2')
    })
    expect(api.listComments).toHaveBeenCalledWith('c2')
    expect(list.map((c) => c.body)).toEqual(['Isa', 'Dalawa'])
    expect(active().cards.c2.commentCount).toBe(2)
  })

  it('adds, changes and deletes, keeping the count up to date', async () => {
    const { sync, active } = await setup()
    api.addComment.mockResolvedValue(comment('k1', 'Bago'))
    let added
    await act(async () => {
      added = await sync().comments.add('p-mid', 'c2', 'Bago')
    })
    expect(api.addComment).toHaveBeenCalledWith('c2', 'Bago')
    expect(added.id).toBe('k1')
    expect(active().cards.c2.commentCount).toBe(1)

    api.editComment.mockResolvedValue({ ...comment('k1', 'Binago'), editedAt: '2026-12-18T07:05:00.000Z' })
    let edited
    await act(async () => {
      edited = await sync().comments.edit('k1', 'Binago')
    })
    expect(api.editComment).toHaveBeenCalledWith('k1', 'Binago')
    expect(edited.body).toBe('Binago')
    expect(active().cards.c2.commentCount).toBe(1)

    await act(() => sync().comments.remove('p-mid', 'c2', 'k1'))
    expect(api.deleteComment).toHaveBeenCalledWith('k1')
    expect(active().cards.c2.commentCount).toBe(0)
  })

  it('waits for a new card to be saved before commenting on it', async () => {
    const saving = deferred()
    api.createCard.mockReturnValue(saving.promise)
    api.addComment.mockResolvedValue(comment('k1', 'Una'))
    const { dispatch, sync } = await setup()
    dispatch({ type: 'ADD_CARD', id: 'c-new', columnId: 'todo', fields: { title: 'Bago' } })
    let adding
    act(() => {
      adding = sync().comments.add('p-mid', 'c-new', 'Una')
    })
    await settle()
    expect(api.addComment).not.toHaveBeenCalled()
    await act(async () => saving.resolve({ id: 'c-new', key: 'MID-4', title: 'Bago', status: 'todo', commentCount: 0 }))
    await act(() => adding)
    expect(api.addComment).toHaveBeenCalledWith('c-new', 'Una')
  })

  it("throws the server's reason, without a save error or a reload, and keeps the count", async () => {
    api.addComment.mockRejectedValue(new ApiError(400, 'Walang laman ang komento'))
    const { sync, active } = await setup()
    await act(() => expect(sync().comments.add('p-mid', 'c2', ' ')).rejects.toThrow('Walang laman ang komento'))
    expect(sync().error).toBeNull()
    expect(api.listProjects).toHaveBeenCalledOnce()
    expect(active().cards.c2.commentCount).toBeUndefined()
  })

  it('gives the same functions on every render', async () => {
    const { sync, dispatch } = await setup()
    const before = sync().comments
    dispatch({ type: 'UPDATE_CARD', id: 'c1', patch: { title: 'X' } })
    expect(sync().comments).toBe(before)
  })
})
