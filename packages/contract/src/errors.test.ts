import { describe, expect, it } from 'vitest';
import { errorDetail } from './errors.js';

describe('errorDetail', () => {
  it('keeps a known key and parameters that fit it', () => {
    expect(errorDetail({ key: 'login_too_many', params: { minutes: 3 } })).toEqual({
      key: 'login_too_many',
      params: { minutes: 3 },
    });
  });

  it('drops an unknown key', () => {
    expect(errorDetail({ key: 'nope', params: {} })).toBeUndefined();
  });

  it('drops parameters of the wrong type', () => {
    expect(errorDetail({ key: 'login_too_many', params: { minutes: 'x' } })).toBeUndefined();
  });

  it('drops anything that is not a detail', () => {
    expect(errorDetail(undefined)).toBeUndefined();
    expect(errorDetail('login_too_many')).toBeUndefined();
  });
});
