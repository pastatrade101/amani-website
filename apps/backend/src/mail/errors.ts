/**
 * The error type the mail engine throws on purpose: an HTTP status, a stable
 * code the CMS and the phone app switch on, a message for people, and optional
 * details (for example the open lead's reference). The mail router turns it
 * into the API envelope; anything else is a bug and becomes a 500.
 */
export class MailError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'MailError';
  }
}

/** Also exported as AppError so the ported engine reads the same as its original. */
export { MailError as AppError };

export const badRequest = (code: string, message: string, details?: unknown) => new MailError(400, code, message, details);
export const forbidden = (message = 'You do not have permission to do this') => new MailError(403, 'forbidden', message);
export const notFound = (what: string) => new MailError(404, 'not_found', `${what} not found`);
export const conflict = (code: string, message: string, details?: unknown) => new MailError(409, code, message, details);
export const unprocessable = (code: string, message: string, details?: unknown) => new MailError(422, code, message, details);
export const tooMany = (code: string, message: string) => new MailError(429, code, message);

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint_name?: string } | null;
  return !!e && e.code === '23505' && (!constraint || e.constraint_name === constraint);
}
