// Sends the emails Daloy needs: the "forgot password" link, and the link
// that invites someone to a project.
//
// Daloy has no email service yet, so consoleMailer prints the links in the
// terminal where the server runs: copy them from there into the browser.
//
// To send real emails later (for example when putting Daloy online), write
// another mailer with the same functions, which uses an email service, and
// pass it to createApp in index.js. Nothing else changes.

export const consoleMailer = {
  async sendPasswordReset({ to, link, minutes }) {
    console.log(`\nPassword reset link for ${to} (works for ${minutes} minutes):\n  ${link}\n`)
  },

  // invitedBy: the email of the project's owner
  async sendProjectInvite({ to, link, projectName, invitedBy }) {
    console.log(`\n${invitedBy} invited ${to} to the project "${projectName}". Invite link:\n  ${link}\n`)
  },
}
