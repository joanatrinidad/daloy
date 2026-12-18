import { describe, expect, it } from 'vitest'
import { MAX_COMMENT_LENGTH } from '../../src/constants.js'
import { HttpError } from '../errors.js'
import {
  parseCardPatch,
  parseColumns,
  parseComment,
  parseCredentials,
  parseEmail,
  parseImport,
  parseInvite,
  parseInviteToken,
  parseName,
  parseNewCard,
  parseNewProject,
  parsePasswordReset,
  parseProjectPatch,
} from '../validate.js'

const UUID = '0b6f3c2e-8a1d-4f5e-9c7b-2d4e6f8a0b1c'

// Runs fn and returns the HttpError it throws
function rejection(fn) {
  try {
    fn()
  } catch (err) {
    return err
  }
  throw new Error('expected a 400 error, but nothing was thrown')
}

function expect400(fn, message) {
  const err = rejection(fn)
  expect(err).toBeInstanceOf(HttpError)
  expect(err.status).toBe(400)
  if (message) expect(err.message).toMatch(message)
}

describe('any body', () => {
  it.each([[null], [undefined], [[]], ['text'], [42]])('rejects %j as not a JSON object', (body) => {
    expect400(() => parseCardPatch(body), 'must be a JSON object')
  })
})

describe('parseNewProject', () => {
  it('returns the cleaned fields of a valid project', () => {
    expect(parseNewProject({ name: '  Garden ', key: 'GAR2', icon: 'palm', id: UUID })).toEqual({
      name: 'Garden',
      key: 'GAR2',
      icon: 'palm',
      id: UUID,
    })
  })

  it.each(['name', 'key', 'icon'])('requires %s', (field) => {
    const body = { name: 'Garden', key: 'GAR', icon: 'palm' }
    delete body[field]
    expect400(() => parseNewProject(body), `${field} is required`)
  })

  it.each(['gar', 'GA R', '', 'ABCDEFGHIJK'])('rejects the key %j', (key) => {
    expect400(() => parseNewProject({ name: 'Garden', key, icon: 'palm' }), 'key')
  })

  it('rejects an id that is not a UUID', () => {
    expect400(() => parseNewProject({ name: 'Garden', key: 'GAR', icon: 'palm', id: '1' }), 'UUID')
  })

  it('rejects a name longer than 60 characters', () => {
    expect400(() => parseNewProject({ name: 'x'.repeat(61), key: 'GAR', icon: 'palm' }), 'at most 60')
  })
})

describe('parseProjectPatch', () => {
  it('ignores the key, which may not change', () => {
    expect(parseProjectPatch({ name: 'New', key: 'NEW' })).toEqual({ name: 'New' })
  })

  it('rejects a blank name', () => {
    expect400(() => parseProjectPatch({ name: '   ' }), "can't be empty")
  })

  it('rejects an icon name with odd characters', () => {
    expect400(() => parseProjectPatch({ icon: '<b>' }), 'icon')
  })
})

describe('parseNewCard', () => {
  it('requires a title', () => {
    expect400(() => parseNewCard({ status: 'todo' }), 'title is required')
  })

  it('keeps known fields and drops unknown ones', () => {
    expect(parseNewCard({ title: 'Hi', status: 'doing', key: 'MID-99', project_id: 'x' })).toEqual({
      title: 'Hi',
      status: 'doing',
    })
  })
})

describe('parseCardPatch', () => {
  it('accepts an empty patch', () => {
    expect(parseCardPatch({})).toEqual({})
  })

  it('rejects a blank title but allows a blank description and assignee', () => {
    expect400(() => parseCardPatch({ title: ' ' }), "can't be empty")
    expect(parseCardPatch({ description: '', assignee: '' })).toEqual({ description: '', assignee: '' })
  })

  it.each([
    ['type', 'epic'],
    ['priority', 'urgent'],
    ['status', 'archived'],
  ])('rejects %s %j', (field, value) => {
    expect400(() => parseCardPatch({ [field]: value }), `${field} must be one of`)
  })

  it('rejects text fields that are not strings', () => {
    expect400(() => parseCardPatch({ assignee: 5 }), 'assignee must be text')
  })

  it('takes an assignee as an email, cleaned up like account emails', () => {
    expect(parseCardPatch({ assignee: ' Mika@Example.COM ' })).toEqual({ assignee: 'mika@example.com' })
    expect(parseCardPatch({ assignee: '   ' })).toEqual({ assignee: '' })
  })

  it.each(['Joana', 'joana@', 'two words@x.co'])('rejects the assignee %j, which is not an email', (assignee) => {
    expect400(() => parseCardPatch({ assignee }), 'pangalan@example.com')
  })

  describe('dueDate', () => {
    it('accepts no date and a real date', () => {
      expect(parseCardPatch({ dueDate: '' })).toEqual({ dueDate: '' })
      expect(parseCardPatch({ dueDate: '2028-02-29' })).toEqual({ dueDate: '2028-02-29' })
    })

    it.each(['2026-02-30', '2026-13-01'])('rejects the impossible date %s', (dueDate) => {
      expect400(() => parseCardPatch({ dueDate }), 'not a real date')
    })

    it.each(['12/24/2026', '2026-1-5', 'tomorrow'])('rejects the format %s', (dueDate) => {
      expect400(() => parseCardPatch({ dueDate }), 'must look like')
    })
  })

  describe('labels', () => {
    it('lowercases, trims and removes duplicate labels', () => {
      expect(parseCardPatch({ labels: [' Design', 'design', 'Frontend '] })).toEqual({ labels: ['design', 'frontend'] })
    })

    it('accepts an empty list', () => {
      expect(parseCardPatch({ labels: [] })).toEqual({ labels: [] })
    })

    it('rejects more than 20 labels', () => {
      expect400(() => parseCardPatch({ labels: Array.from({ length: 21 }, (_, i) => `l${i}`) }), 'at most 20')
    })

    it('rejects a list that is not an array, and blank labels', () => {
      expect400(() => parseCardPatch({ labels: 'design' }), 'must be a list')
      expect400(() => parseCardPatch({ labels: [' '] }), "can't be empty")
    })
  })
})

describe('parseColumns', () => {
  it('returns the columns of a valid body', () => {
    const columns = [
      { id: 'todo', cardIds: ['a', 'b'] },
      { id: 'done', cardIds: [] },
    ]
    expect(parseColumns({ columns })).toEqual(columns)
  })

  it('rejects a missing or non-list columns field', () => {
    expect400(() => parseColumns({}), 'columns must be a list')
    expect400(() => parseColumns({ columns: 'todo' }), 'columns must be a list')
  })

  it('rejects an unknown column and a column listed twice', () => {
    expect400(() => parseColumns({ columns: [{ id: 'later', cardIds: [] }] }), 'column id')
    expect400(
      () => parseColumns({ columns: [{ id: 'todo', cardIds: [] }, { id: 'todo', cardIds: [] }] }),
      'listed twice',
    )
  })

  it('rejects card ids that are not strings', () => {
    expect400(() => parseColumns({ columns: [{ id: 'todo', cardIds: [1] }] }), 'list of card ids')
    expect400(() => parseColumns({ columns: [{ id: 'todo' }] }), 'list of card ids')
  })
})

describe('parseImport', () => {
  const P = '11111111-1111-4111-8111-111111111111'
  const A = '22222222-2222-4222-8222-222222222222'
  const B = '33333333-3333-4333-8333-333333333333'

  // A project as the React app keeps it
  function browserProject(overrides = {}) {
    return {
      id: P,
      name: 'From my browser',
      key: 'FMB',
      icon: 'palm',
      nextNum: 3,
      columns: [
        { id: 'todo', title: 'To Do', cardIds: [A] },
        { id: 'doing', title: 'In Progress', cardIds: [] },
        { id: 'review', title: 'In Review', cardIds: [] },
        { id: 'done', title: 'Done', cardIds: [B] },
      ],
      cards: {
        [A]: { id: A, key: 'FMB-1', title: 'One', description: '', type: 'task', priority: 'high', assignee: 'Joana', dueDate: '2026-12-20', labels: ['home'] },
        [B]: { id: B, key: 'FMB-2', title: 'Two', description: 'notes', type: 'bug', priority: 'low', assignee: '', dueDate: '', labels: [] },
      },
      ...overrides,
    }
  }

  it('flattens each project into its cards in board order, with their column', () => {
    const [p] = parseImport({ projects: [browserProject()] })
    expect(p).toMatchObject({ id: P, name: 'From my browser', key: 'FMB', icon: 'palm', nextNum: 3 })
    expect(p.cards.map((c) => [c.key, c.status])).toEqual([
      ['FMB-1', 'todo'],
      ['FMB-2', 'done'],
    ])
    expect(p.cards[0]).toMatchObject({ priority: 'high', assignee: 'Joana', dueDate: '2026-12-20', labels: ['home'] })
  })

  it('accepts an empty list', () => {
    expect(parseImport({ projects: [] })).toEqual([])
  })

  it('raises nextNum above the highest card number', () => {
    const [p] = parseImport({ projects: [browserProject({ nextNum: 1 })] })
    expect(p.nextNum).toBe(3)
  })

  it('leaves out cards that are not in any column', () => {
    const project = browserProject()
    project.columns[3].cardIds = []
    expect(parseImport({ projects: [project] })[0].cards.map((c) => c.key)).toEqual(['FMB-1'])
  })

  it('names the project in the error', () => {
    const project = browserProject()
    project.cards[A].priority = 'urgent'
    expect400(() => parseImport({ projects: [project] }), /^Project "From my browser": priority must be one of/)
  })

  it.each([
    ['projects is not a list', { projects: 'x' }, 'projects must be a list'],
    ['a project has no id', { projects: [browserProject({ id: undefined })] }, 'id is required'],
    ['two projects share an id', { projects: [browserProject(), browserProject({ key: 'OTH' })] }, 'listed twice'],
    ['two projects share a key', { projects: [browserProject(), browserProject({ id: A, key: 'FMB', cards: {}, columns: [] })] }, 'uses the key FMB'],
    ['cards is missing', { projects: [browserProject({ cards: undefined })] }, 'cards must be an object'],
    ['nextNum is not a whole number', { projects: [browserProject({ nextNum: 1.5 })] }, 'nextNum must be a whole number'],
  ])('rejects the body when %s', (_, body, message) => {
    expect400(() => parseImport(body), message)
  })

  it('rejects a card listed in a column but missing from cards', () => {
    const project = browserProject()
    delete project.cards[B]
    expect400(() => parseImport({ projects: [project] }), 'has no details')
  })

  it('rejects a card listed twice, or whose id does not match', () => {
    const twice = browserProject()
    twice.columns[1].cardIds = [A]
    expect400(() => parseImport({ projects: [twice] }), 'appears twice')

    const mismatched = browserProject()
    mismatched.cards[A] = { ...mismatched.cards[A], id: B }
    expect400(() => parseImport({ projects: [mismatched] }), 'different id')
  })

  it('rejects a card key that does not look like MID-12', () => {
    const project = browserProject()
    project.cards[A].key = 'one'
    expect400(() => parseImport({ projects: [project] }), 'must look like MID-12')
  })
})

describe('parseCredentials', () => {
  it('trims and lowercases the email, and keeps the password exactly as typed', () => {
    expect(parseCredentials({ email: '  Joana@Example.COM ', password: ' spaced pass ' })).toEqual({
      email: 'joana@example.com',
      password: ' spaced pass ',
      remember: true,
    })
  })

  it('remembers the login unless remember is sent as false', () => {
    expect(parseCredentials({ email: 'a@b.co', password: 'x', remember: false }).remember).toBe(false)
    expect(parseCredentials({ email: 'a@b.co', password: 'x', remember: true }).remember).toBe(true)
    expect400(() => parseCredentials({ email: 'a@b.co', password: 'x', remember: 'no' }), 'remember must be true or false')
  })

  it.each([
    [{ password: 'correct horse' }, 'Ilagay ang iyong email'],
    [{ email: '   ', password: 'correct horse' }, 'Ilagay ang iyong email'],
    [{ email: 'joana', password: 'correct horse' }, 'Maglagay ng email na tulad ng pangalan@example.com'],
    [{ email: 'jo ana@example.com', password: 'correct horse' }, 'Maglagay ng email na tulad ng pangalan@example.com'],
    [{ email: `${'a'.repeat(250)}@b.co`, password: 'correct horse' }, 'Maglagay ng email na tulad ng pangalan@example.com'],
    [{ email: 'joana@example.com' }, 'Ilagay ang iyong password'],
    [{ email: 'joana@example.com', password: '' }, 'Ilagay ang iyong password'],
    [{ email: 'joana@example.com', password: 42 }, 'Ilagay ang iyong password'],
    [{ email: 'joana@example.com', password: 'x'.repeat(201) }, 'Hanggang 200 character'],
  ])('rejects %j', (body, message) => {
    expect400(() => parseCredentials(body), message)
  })

  it('asks for at least 8 characters only for a new account', () => {
    expect(parseCredentials({ email: 'a@b.co', password: 'short' })).toEqual({ email: 'a@b.co', password: 'short', remember: true })
    expect400(() => parseCredentials({ email: 'a@b.co', password: 'short' }, { newAccount: true }), 'hindi bababa sa 8 character')
    expect(parseCredentials({ email: 'a@b.co', password: '12345678' }, { newAccount: true }).password).toBe('12345678')
  })

  it('takes an optional name for a new account only', () => {
    expect(parseCredentials({ email: 'a@b.co', password: '12345678', name: ' Ana ' }, { newAccount: true }).name).toBe('Ana')
    expect(parseCredentials({ email: 'a@b.co', password: '12345678' }, { newAccount: true }).name).toBe('')
    expect(parseCredentials({ email: 'a@b.co', password: 'x', name: 'Ana' })).not.toHaveProperty('name')
  })
})

describe('parseEmail', () => {
  it('trims and lowercases the email, and ignores anything else sent', () => {
    expect(parseEmail({ email: ' Joana@Example.COM ', password: 'x' })).toEqual({ email: 'joana@example.com' })
  })

  it.each([
    [{}, 'Ilagay ang iyong email'],
    [{ email: 'joana' }, 'Maglagay ng email na tulad ng pangalan@example.com'],
    [null, 'JSON object'],
  ])('rejects %j', (body, message) => {
    expect400(() => parseEmail(body), message)
  })
})

describe('parsePasswordReset', () => {
  const TOKEN = 'a'.repeat(40) + '-_1' // 43 characters, like a real one

  it('keeps the token and the new password', () => {
    expect(parsePasswordReset({ token: TOKEN, password: 'new password' })).toEqual({ token: TOKEN, password: 'new password' })
  })

  it.each([
    [{ password: 'new password' }],
    [{ token: 42, password: 'new password' }],
    [{ token: 'too-short', password: 'new password' }],
    [{ token: `${TOKEN.slice(1)}!`, password: 'new password' }],
  ])('calls a token that could not be real a link that no longer works: %j', (body) => {
    expect400(() => parsePasswordReset(body), "Hindi na gumagana ang reset link na ito. Humingi ng bago.")
  })

  it('needs a new password of 8 to 200 characters', () => {
    expect400(() => parsePasswordReset({ token: TOKEN }), 'Ilagay ang iyong password')
    expect400(() => parsePasswordReset({ token: TOKEN, password: 'short' }), 'hindi bababa sa 8 character')
    expect400(() => parsePasswordReset({ token: TOKEN, password: 'x'.repeat(201) }), 'Hanggang 200 character')
  })
})

describe('parseInvite', () => {
  it('trims and lowercases the email', () => {
    expect(parseInvite({ email: ' Mika@Example.COM ' })).toEqual({ email: 'mika@example.com', name: '' })
  })

  it('takes an optional name, with spaces tidied', () => {
    expect(parseInvite({ email: 'mika@example.com', name: '  Mika   Santos ' })).toEqual({ email: 'mika@example.com', name: 'Mika Santos' })
    expect400(() => parseInvite({ email: 'mika@example.com', name: 'x'.repeat(61) }), 'Hanggang 60 character')
    expect400(() => parseInvite({ email: 'mika@example.com', name: 5 }), 'Dapat text')
  })
})

describe('parseName', () => {
  it('needs a name, which may be empty', () => {
    expect(parseName({ name: ' Joana ' })).toEqual({ name: 'Joana' })
    expect(parseName({ name: '' })).toEqual({ name: '' })
    expect400(() => parseName({}), 'name is required')
  })

  it.each([
    [{}, 'Ilagay ang email ng iimbitahan'],
    [{ email: 'mika' }, 'pangalan@example.com'],
    [null, 'JSON object'],
  ])('rejects %j', (body, message) => {
    expect400(() => parseInvite(body), message)
  })
})

describe('parseInviteToken', () => {
  const TOKEN = 'b'.repeat(40) + '-_2'

  it('keeps the token', () => {
    expect(parseInviteToken({ token: TOKEN, extra: 1 })).toEqual({ token: TOKEN })
  })

  it.each([[{}], [{ token: 42 }], [{ token: 'short' }], [{ token: `${TOKEN.slice(1)}!` }]])(
    'calls a token that could not be real an invite that no longer works: %j',
    (body) => {
      expect400(() => parseInviteToken(body), 'Hindi na gumagana ang imbitasyong ito')
    },
  )
})

describe('parseComment', () => {
  it('keeps line breaks inside, and trims the ends', () => {
    expect(parseComment({ body: '\n  Tapos na ang disenyo.\n\nPaki-check.  \n', extra: 1 })).toEqual({
      body: 'Tapos na ang disenyo.\n\nPaki-check.',
    })
  })

  it(`allows up to ${MAX_COMMENT_LENGTH} characters`, () => {
    expect(parseComment({ body: 'a'.repeat(MAX_COMMENT_LENGTH) }).body).toHaveLength(MAX_COMMENT_LENGTH)
  })

  it.each([
    [{}, 'Walang laman ang komento'],
    [{ body: '   \n ' }, 'Walang laman ang komento'],
    [{ body: 42 }, 'Walang laman ang komento'],
    [{ body: 'a'.repeat(MAX_COMMENT_LENGTH + 1) }, `Hanggang ${MAX_COMMENT_LENGTH} character lang ang komento`],
    [null, 'JSON object'],
  ])('rejects %j', (body, message) => {
    expect400(() => parseComment(body), message)
  })
})
