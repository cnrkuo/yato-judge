import { Logger } from '@nestjs/common';
import { ORPCError, type ORPCModuleConfig } from '@orpc/nest';
import { DomainError } from './errors.js';

const logger = new Logger('oRPC');

export const OK = { ok: true } as const;

const typed = (error: DomainError) => new ORPCError(error.code, { message: error.message, data: error.detail });

/**
 * For procedures that stream: an event stream has already answered 200 when
 * something goes wrong halfway, so the interceptor below never sees it.
 * This gives such late {@link DomainError}s the same typed form, as the
 * stream's closing error event.
 */
export async function* withTypedErrors<T>(events: AsyncIterable<T>): AsyncGenerator<T, void, undefined> {
  try {
    yield* events;
  } catch (error) {
    throw error instanceof DomainError ? typed(error) : error;
  }
}

/**
 * Replaces U+0000, which PostgreSQL cannot store as text, with U+FFFD in
 * every text of a request, as browsers do in HTML. Files are left alone.
 */
function replaceNullCharacters(input: unknown): void {
  const left = [input];
  while (left.length > 0) {
    const part = left.pop();
    if (typeof part !== 'object' || part === null) continue;
    for (const [key, value] of Object.entries(part)) {
      if (typeof value !== 'string') left.push(value);
      else if (value.includes('\0')) (part as Record<string, unknown>)[key] = value.replaceAll('\0', '\uFFFD');
    }
  }
}

/**
 * Translates service-layer {@link DomainError}s into the typed errors declared
 * in the contract, and logs any unexpected error before it becomes a 500.
 */
export const orpcConfig: ORPCModuleConfig = {
  interceptors: [
    async ({ input, next }) => {
      try {
        replaceNullCharacters(input);
        return await next();
      } catch (error) {
        if (error instanceof DomainError) {
          throw typed(error);
        }
        if (!(error instanceof ORPCError)) {
          // Drizzle's error only names the query; the reason is its cause.
          const cause = error instanceof Error && error.cause !== undefined ? `\nCaused by: ${error.cause}` : '';
          logger.error((error instanceof Error ? (error.stack ?? error.message) : String(error)) + cause);
        }
        throw error;
      }
    },
  ],
};
