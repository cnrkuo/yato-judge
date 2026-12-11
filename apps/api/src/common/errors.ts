import { ERROR_PARAMS, type ErrorDetail } from '@yato/contract';

export type DomainErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'TOO_MANY_REQUESTS'
  | 'SERVICE_UNAVAILABLE';

/**
 * Errors raised by the service layer. They carry no transport details; the
 * oRPC interceptor in `app.module.ts` translates them into contract errors.
 */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  /**
   * The key and parameters the web translates; the English message stays for
   * other clients. Not enumerable: an error's identity is its message.
   */
  readonly detail?: ErrorDetail;

  constructor(code: DomainErrorCode, message: string, detail?: ErrorDetail) {
    super(message);
    this.code = code;
    this.name = new.target.name;
    Object.defineProperty(this, 'detail', { value: detail, enumerable: false });
  }
}

export class BadRequestError extends DomainError {
  constructor(message = 'Bad request', detail?: ErrorDetail) {
    super('BAD_REQUEST', message, detail);
  }
}
export class UnauthorizedError extends DomainError {
  constructor(message = 'Please log in first', detail?: ErrorDetail) {
    super('UNAUTHORIZED', message, detail);
  }
}
export class ForbiddenError extends DomainError {
  constructor(message = 'Access denied', detail?: ErrorDetail) {
    super('FORBIDDEN', message, detail);
  }
}
export class NotFoundError extends DomainError {
  constructor(what = 'Resource', detail?: ErrorDetail) {
    // A problem, submission, contest or user has a translatable name; anything else keeps English.
    const key = `not_found_${what.toLowerCase()}`;
    const translatable = Object.hasOwn(ERROR_PARAMS, key) ? ({ key, params: {} } as ErrorDetail) : undefined;
    super('NOT_FOUND', `${what} not found`, detail ?? translatable);
  }
}
export class ConflictError extends DomainError {
  constructor(message: string, detail?: ErrorDetail) {
    super('CONFLICT', message, detail);
  }
}
/** Too soon after the previous request of its kind; the message says when to retry. */
export class TooManyRequestsError extends DomainError {
  constructor(message: string, detail?: ErrorDetail) {
    super('TOO_MANY_REQUESTS', message, detail);
  }
}
/** A dependency (the message queue) is down; the request may be retried. */
export class ServiceUnavailableError extends DomainError {
  constructor(message = 'Service temporarily unavailable', detail?: ErrorDetail) {
    super('SERVICE_UNAVAILABLE', message, detail);
  }
}
