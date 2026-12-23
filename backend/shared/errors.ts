type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415;

export class HttpError extends Error {
  constructor(public status: ErrorStatus, message: string) { super(message); }
}
