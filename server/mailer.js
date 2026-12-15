// Sends the emails Daloy needs. For now that's only the "forgot password" link.
//
// Daloy has no email service yet, so consoleMailer prints the link in the
// terminal where the server runs: copy it from there into the browser.
//
// To send real emails later (for example when putting Daloy online), write
// another mailer with the same sendPasswordReset function, which uses an
// email service, and pass it to createApp in index.js. Nothing else changes.

export const consoleMailer = {
  async sendPasswordReset({ to, link, minutes }) {
    console.log(`\nPassword reset link for ${to} (works for ${minutes} minutes):\n  ${link}\n`)
  },
}
