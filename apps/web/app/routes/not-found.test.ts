import { describe, expect, it } from 'vitest';
import { action, loader } from './not-found';

describe('an address that no page has', () => {
  it.each([
    ['opened', loader],
    ['sent a form', action],
  ])('is a 404 when %s, which leaves the words to the error page', async (_how, answer) => {
    const thrown = await Promise.resolve()
      .then(answer)
      .catch((error: unknown) => error);
    expect(thrown).toMatchObject({ data: null, init: { status: 404 } });
  });
});
