/** An error whose message is safe to show to the client. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Describes an error without its message, which could contain user text, keys or addresses. */
export function safeError(err) {
  const where = String(err?.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 4).map((l) => l.trim());
  return [err?.name ?? 'Error', err?.code, ...where].filter(Boolean).join(' | ');
}
