import { describe, expect, it } from 'vitest';
import { readState, writeState } from './state.ts';

const STATE = `last_synced_sha: 3df430b4e699f4e7e134715859605a43eb8e511b
last_synced_date: 2026-12-09
audience:
  primary: Teachers and contest organizers — run YATO for a school lab.
  secondary:
    - Operators — sysadmins running YATO on their own servers.
  inferred: false
ask_audience: true
`;

describe('readState', () => {
  it('reads the sync point and the audience from the docs state file', () => {
    expect(readState(STATE)).toEqual({
      lastSyncedSha: '3df430b4e699f4e7e134715859605a43eb8e511b',
      lastSyncedDate: '2026-12-09',
      audience: {
        primary: 'Teachers and contest organizers — run YATO for a school lab.',
        secondary: ['Operators — sysadmins running YATO on their own servers.'],
      },
    });
  });

  it('rejects a state file without the sync point', () => {
    expect(() => readState('audience:\n  primary: P\n  secondary: []\n')).toThrow(
      'expected last_synced_sha, last_synced_date and an audience',
    );
  });
});

describe('writeState', () => {
  it('changes only the sha and the date, keeping every other line', () => {
    const written = writeState(STATE, 'abc', '2027-01-04');

    expect(readState(written)).toEqual({
      lastSyncedSha: 'abc',
      lastSyncedDate: '2027-01-04',
      audience: {
        primary: 'Teachers and contest organizers — run YATO for a school lab.',
        secondary: ['Operators — sysadmins running YATO on their own servers.'],
      },
    });

    expect(written.split('\n').filter((line) => !line.startsWith('last_synced_'))).toEqual(
      STATE.split('\n').filter((line) => !line.startsWith('last_synced_')),
    );
  });
});
