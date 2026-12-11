# Daloy ᜇᜎᜓᜌ᜔

*mga gawaing dumadaloy*

Daloy (Filipino for "flow") is a kanban board for keeping track of tasks across projects.

## Features

- Several projects, each with its own board and short key (like `MID-12`)
- Columns for To Do, In Progress, In Review and Done
- Drag and drop to move and reorder cards
- Cards with a type, priority, assignee, due date and labels
- Dark theme (*Gabi sa Ilog*) and light theme (*Banig*)
- Everything is saved on a small server with a SQLite database

## Running it

You need Node 22.13 or newer, which has SQLite built in.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

`npm run dev` starts two things side by side:

- **web**: the React app (Vite) on port 5173
- **api**: the server on port 3001, which keeps everything in `server/daloy.db`

Vite passes every request to `/api` on to the server, so the browser only talks to port 5173. To run just one of them, use `npm run web` or `npm run server`.

The database file is made on the first run with demo projects. To start over, stop the server and delete `server/daloy.db`.

If the server isn't running, the app says it can't reach it and offers to try again. If a change can't be saved, the app shows why and reloads the board, so it never shows changes that weren't saved.

### Moving a board saved by an older version

Older versions saved the board in the browser. If the app finds one, it offers to copy it to the server. Copying replaces the projects on the server; keeping the server's board leaves it as it is. Either way the app doesn't ask again, and the old copy stays in the browser.

## The API

| Method | Address | Does |
| --- | --- | --- |
| GET | `/api/projects` | All projects with their columns and cards |
| POST | `/api/projects` | Create a project: `{ name, key, icon, id? }` |
| PATCH | `/api/projects/:id` | Change a project's `name` or `icon` |
| DELETE | `/api/projects/:id` | Delete a project and its cards |
| PUT | `/api/projects/:id/columns` | Save the card order after drag and drop: `{ columns: [{ id, cardIds }] }` |
| POST | `/api/projects/:id/cards` | Add a card: `{ title, status?, type?, priority?, ..., id? }` |
| PATCH | `/api/cards/:id` | Change a card; `status` moves it to another column |
| DELETE | `/api/cards/:id` | Delete a card |
| POST | `/api/import` | Replace all projects with the ones sent: `{ projects: [...] }` |

Errors come back as `{ "error": "what went wrong" }` with a 400, 404, 409 or 500 status.

There is no login yet, so the server only accepts connections from this computer.

## Other commands

- `npm test`: run the tests
- `npm run build`: make a production build in `dist/`
- `npm run lint`: check the code

## Built with

React, Vite and dnd-kit. The server uses Express and SQLite.
