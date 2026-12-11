// An error that should reach the browser as an HTTP status and message,
// e.g. throw new HttpError(404, 'Project not found').
// The error handler in app.js turns it into: 404 { "error": "Project not found" }
export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
