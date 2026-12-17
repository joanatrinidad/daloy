// Waits until the API server answers on /api/health, then exits.
// `npm run dev` runs this before Vite, so the browser's first requests don't
// reach Vite's proxy while the server is still starting.
//
// Checks API_URL if it is set (the same address vite.config.js uses),
// otherwise http://localhost:3001. Gives up after 30 seconds.

const url = new URL('/api/health', process.env.API_URL || 'http://localhost:3001')
const GIVE_UP_AFTER_MS = 30_000
const TRY_EVERY_MS = 250

const started = Date.now()
for (;;) {
  try {
    const res = await fetch(url)
    if (res.ok) break
  } catch {
    // Not listening yet: try again
  }
  if (Date.now() - started > GIVE_UP_AFTER_MS) {
    console.error(`The API didn't answer at ${url} within ${GIVE_UP_AFTER_MS / 1000} seconds.`)
    process.exit(1)
  }
  await new Promise((resolve) => setTimeout(resolve, TRY_EVERY_MS))
}
