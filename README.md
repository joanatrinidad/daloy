# Daloy ᜇᜎᜓᜌ᜔

*mga gawaing dumadaloy*

Daloy (Filipino for "flow") is a kanban board for keeping track of tasks across projects.

## Features

- Several projects, each with its own board and short key (like `MID-12`)
- Columns for To Do, In Progress, In Review and Done
- Drag and drop to move and reorder cards
- Cards with a type, priority, assignee, due date and labels
- Comments on cards, for everyone in the project
- Dark theme (*Gabi sa Ilog*) and light theme (*Banig*)
- Accounts: log in with your email and password, and see only your own projects
- Forgot your password? Get a link to choose a new one
- Everything is saved on a small server with a SQLite database

## Running it

You need Node 22.13 or newer, which has SQLite built in.

```bash
npm install
npm run dev
```

Then open http://localhost:5173 and create an account. New accounts start with an empty board.

`npm run dev` starts two things side by side:

- **web**: the React app (Vite) on port 5173
- **api**: the server on port 3001, which keeps everything in `server/daloy.db`

Vite passes every request to `/api` on to the server, so the browser only talks to port 5173. Vite waits until the server answers before it starts, and gives up after 30 seconds. To run just one of them, use `npm run web` or `npm run server`.

The database file is made on the first run. To start over, stop the server and delete `server/daloy.db`; that deletes every account too.

If you used the version from before accounts, the server removes the projects saved then the first time it starts. They had no owner, so they aren't given to anyone.

### Forgot password

"Forgot password?" on the login screen asks for your email and sends a link for choosing a new password. The link works once, for 1 hour, and only the newest one works. Saving the new password logs out every other browser using the account.

Daloy can't send emails yet, so the server prints the link in its terminal instead:

```
Password reset link for you@example.com (works for 60 minutes):
  http://localhost:5173/#reset=...
```

Open that link in the browser. To send real emails, write a mailer that uses an email service (see `server/mailer.js`) and pass it to `createApp` in `server/index.js`. If the app isn't at http://localhost:5173, set `APP_URL` so the links point to the right place.

If the server isn't running, the app says it can't reach it and offers to try again. If a change can't be saved, the app shows why and reloads the board, so it never shows changes that weren't saved.

### Comments

Open a card to see its comments under its details. Everyone in the project can read them and write their own; a comment is saved as soon as it is sent (the "Magkomento" button, or Ctrl+Enter), separately from the card's "I-save". People can change and delete their own comments, and a project's owner can delete anyone's. Cards with comments show how many on the board.

A comment stays when the person who wrote it leaves the project, and is deleted with its card.

### Moving a board saved by an older version

Older versions saved the board in the browser. If the app finds one after you log in, it offers to copy it to your account. Copying replaces the projects in your account; saying no leaves them as they are. Either way the app doesn't ask again, and the old copy stays in the browser.

## The API

| Method | Address | Does |
| --- | --- | --- |
| POST | `/api/register` | Make an account and log in: `{ email, password }` (8+ characters) |
| POST | `/api/login` | Log in: `{ email, password }` |
| POST | `/api/logout` | Log out this browser |
| GET | `/api/me` | Who is logged in: `{ user: { id, email, name, photo, previousPhoto } }` |
| PUT | `/api/me/photo` | Set your profile photo: `{ photo }`, a `data:` URL of a JPEG, PNG or WebP up to 300 KB. The one it replaces is kept as `previousPhoto` |
| POST | `/api/me/photo/restore` | Go back to your previous photo; it swaps places with the current one |
| POST | `/api/me/photo/hide` | Go back to the initials icon; your photo is kept as `previousPhoto` |
| DELETE | `/api/me/photo` | Remove your profile photo (the previous one stays) |
| GET | `/api/photos/:id` | A profile photo, from the `photo` URL of a user, member or comment author. A `previousPhoto` only opens for its owner |
| POST | `/api/forgot-password` | Email a reset link: `{ email }`. Answers 204 whether or not an account uses the email |
| POST | `/api/reset-password` | Choose a new password with the link's token and log in: `{ token, password }` |
| GET | `/api/projects` | All projects with their columns and cards |
| POST | `/api/projects` | Create a project: `{ name, key, icon, id? }` |
| PATCH | `/api/projects/:id` | Change a project's `name` or `icon` |
| DELETE | `/api/projects/:id` | Delete a project and its cards |
| PUT | `/api/projects/:id/columns` | Save the card order after drag and drop: `{ columns: [{ id, cardIds }] }` |
| POST | `/api/projects/:id/cards` | Add a card: `{ title, status?, type?, priority?, ..., id? }` |
| PATCH | `/api/cards/:id` | Change a card; `status` moves it to another column |
| DELETE | `/api/cards/:id` | Delete a card and its comments |
| GET | `/api/cards/:id/comments` | A card's comments, oldest first |
| POST | `/api/cards/:id/comments` | Add a comment: `{ body }` (up to 5000 characters) |
| PATCH | `/api/comments/:id` | Change your own comment: `{ body }` |
| DELETE | `/api/comments/:id` | Delete your own comment, or any comment in a project you own |
| POST | `/api/import` | Replace all your projects with the ones sent: `{ projects: [...] }` |

Everything except `/api/health`, `/api/register`, `/api/login`, `/api/logout`, `/api/forgot-password` and `/api/reset-password` needs you to be logged in. Logging in sets a `daloy_session` cookie that the browser sends with every request; it lasts 30 days. Another user's projects and cards answer 404, as if they weren't there.

Errors come back as `{ "error": "what went wrong" }` with a 400, 401, 403, 404, 409, 429 or 500 status. After 10 wrong passwords, logging in from the same address pauses for 15 minutes. After 5 reset emails in an hour, asking for more from the same address pauses too.

Passwords are stored only as scrypt hashes, and session and reset tokens only as SHA-256 hashes. Set `NODE_ENV=production` when serving over HTTPS so the cookie is only sent securely.

## Other commands

- `npm test`: run the tests
- `npm run build`: make a production build in `dist/`
- `npm run lint`: check the code

## Built with

React, Vite and dnd-kit. The server uses Express and SQLite.
