type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429 | 415;

export class HttpError extends Error {
  constructor(public status: ErrorStatus, message: string) { super(message); }
}
