// Sharing a project with other people.
//
// How it works:
//   1. The owner invites someone by email. They are a member right away, but
//      'pending': cards can already be assigned to them, but they can't open
//      the project yet. An email with an invite link goes to them.
//   2. They open the link, log in (or make an account) with that email, and
//      the invite is accepted: the project shows up in their sidebar.
//   3. The owner can remove anyone, and a member can leave. Cards assigned
//      to them become unassigned.
//
// Why a link, and not simply "whoever has an account with that email":
// Daloy doesn't check that people own the email they sign up with. Only the
// person reading that inbox gets the link, so the link is the proof.
//
// Like sessions and reset links, only a hash of the link's token is stored.

import { randomUUID } from 'node:crypto'
import { hashToken, newToken } from './auth.js'
import { OWNER_ONLY, checkOwner, getProject, roleIn } from './board.js'
import { transaction } from './db.js'
import { HttpError } from './errors.js'

export const MAX_MEMBERS = 50

const projectInfo = (db, projectId) =>
  db
    .prepare(
      `SELECT projects.name, users.email AS owner_email, users.name AS owner_name
       FROM projects JOIN users ON users.id = projects.user_id WHERE projects.id = ?`,
    )
    .get(projectId)

// What the invite email needs. token goes in the link and is never stored.
// invitedBy: the owner's name, or their email if they haven't set one.
function inviteMail(db, projectId, email, token) {
  const project = projectInfo(db, projectId)
  return { to: email, token, projectName: project.name, invitedBy: project.owner_name || project.owner_email }
}

// Invites `email` (already checked and lowercased) to the project. Owner only.
// name: what to call them ('' for none) until they join and pick their own.
// Returns { project, mail } with the updated project and what to email, or
// null when the user can't open the project.
export function inviteMember(db, userId, projectId, email, name = '') {
  return transaction(db, () => {
    if (!checkOwner(db, userId, projectId)) return null
    if (email === projectInfo(db, projectId).owner_email) {
      throw new HttpError(400, 'Ikaw ang may-ari ng proyektong ito, kaya kasali ka na')
    }
    const existing = db.prepare('SELECT user_id FROM project_members WHERE project_id = ? AND email = ?').get(projectId, email)
    if (existing) {
      throw new HttpError(
        409,
        existing.user_id ? `Kasali na si ${email}` : `Naimbitahan na si ${email}. Puwede mong ipadala muli ang imbitasyon.`,
      )
    }
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM project_members WHERE project_id = ?').get(projectId)
    if (n >= MAX_MEMBERS) throw new HttpError(400, `Hanggang ${MAX_MEMBERS} miyembro lang ang isang proyekto`)

    const token = newToken()
    db.prepare('INSERT INTO project_members (id, project_id, email, name, token_hash) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(),
      projectId,
      email,
      name,
      hashToken(token),
    )
    return { project: getProject(db, userId, projectId), mail: inviteMail(db, projectId, email, token) }
  })
}

// Changes the name of someone invited who hasn't joined yet. Owner only.
// Once they join, the name on their own account is what everyone sees.
// Returns the updated project, or null when there is no such member.
export function renameInvite(db, userId, projectId, memberId, name) {
  return transaction(db, () => {
    if (!checkOwner(db, userId, projectId)) return null
    const member = db.prepare('SELECT email, user_id FROM project_members WHERE id = ? AND project_id = ?').get(memberId, projectId)
    if (!member) return null
    if (member.user_id) throw new HttpError(409, `Sumali na si ${member.email}, kaya siya na ang magpapalit ng pangalan niya`)
    db.prepare('UPDATE project_members SET name = ? WHERE id = ?').run(name, memberId)
    return getProject(db, userId, projectId)
  })
}

// Emails a pending invite again, with a new link: the old one stops working.
// Owner only. Returns what to email, or null when there is no such member.
export function resendInvite(db, userId, projectId, memberId) {
  return transaction(db, () => {
    if (!checkOwner(db, userId, projectId)) return null
    const member = db.prepare('SELECT email, user_id FROM project_members WHERE id = ? AND project_id = ?').get(memberId, projectId)
    if (!member) return null
    if (member.user_id) throw new HttpError(409, `Kasali na si ${member.email}`)
    const token = newToken()
    db.prepare('UPDATE project_members SET token_hash = ? WHERE id = ?').run(hashToken(token), memberId)
    return inviteMail(db, projectId, member.email, token)
  })
}

// Takes someone out of the project: the owner can remove anyone, and members
// can remove themselves (leave). Their cards in the project become
// unassigned. true if someone was removed.
export function removeMember(db, userId, projectId, memberId) {
  return transaction(db, () => {
    const role = roleIn(db, userId, projectId)
    if (!role) return false
    const member = db.prepare('SELECT email, user_id FROM project_members WHERE id = ? AND project_id = ?').get(memberId, projectId)
    if (!member) return false
    if (role !== 'owner' && member.user_id !== userId) throw new HttpError(403, OWNER_ONLY)
    db.prepare('DELETE FROM project_members WHERE id = ?').run(memberId)
    db.prepare("UPDATE cards SET assignee = '' WHERE project_id = ? AND assignee = ?").run(projectId, member.email)
    return true
  })
}

const findByToken = (db, token) => db.prepare('SELECT * FROM project_members WHERE token_hash = ?').get(hashToken(token))

// What an invite link is for, shown before logging in:
// { email, name, projectName, invitedBy }, or null when the link no longer
// works. name is what the owner called them, to fill in when signing up.
export function findInvite(db, token) {
  const member = findByToken(db, token)
  if (!member) return null
  const project = projectInfo(db, member.project_id)
  return { email: member.email, name: member.name, projectName: project.name, invitedBy: project.owner_name || project.owner_email }
}

// Joins the project the link invites to. user must be logged in with the
// invited email. Returns { projectId }, or null when the link no longer works
// (already used, sent again since, or the invite was taken back).
export function acceptInvite(db, user, token) {
  return transaction(db, () => {
    const member = findByToken(db, token)
    if (!member) return null
    if (member.email !== user.email) {
      throw new HttpError(
        403,
        `Para kay ${member.email} ang imbitasyong ito, pero naka-log in ka bilang ${user.email}. Mag-log in gamit ang ${member.email} para sumali.`,
      )
    }
    db.prepare('UPDATE project_members SET user_id = ?, token_hash = NULL WHERE id = ?').run(user.id, member.id)
    return { projectId: member.project_id }
  })
}
