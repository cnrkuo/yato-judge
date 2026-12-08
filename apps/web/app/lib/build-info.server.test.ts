import { describe, expect, it } from 'vitest';
import { buildInfo, runGit, versionOfTag } from './build-info.server';

describe('versionOfTag', () => {
  it('reads a release tag', () => {
    expect(versionOfTag('v1.2.3')).toBe('1.2.3');
  });

  it('gives 0.0.0 for anything else: master, other tags, no git', () => {
    for (const tag of [null, '', 'v1.2', 'nightly', 'v1.2.3-rc.1'])
      expect(versionOfTag(tag), String(tag)).toBe('0.0.0');
  });
});

describe('buildInfo', () => {
  const git = (answers: Record<string, string | null>) => (args: string) => answers[args] ?? null;

  it('takes what the image was built with', () => {
    expect(buildInfo({ YATO_VERSION: '1.4.0', YATO_COMMIT: 'abc1234' }, git({}))).toEqual({
      version: '1.4.0',
      commit: 'abc1234',
    });
  });

  it('asks git when the build did not say', () => {
    const repo = git({ 'describe --tags --exact-match': 'v2.0.1', 'rev-parse --short HEAD': '471f446' });
    expect(buildInfo({}, repo)).toEqual({ version: '2.0.1', commit: '471f446' });
  });

  it('reads the real repository by default', () => {
    // Tests run from a git checkout, here and in CI.
    const { version, commit } = buildInfo({});
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(commit).toMatch(/^[0-9a-f]{7,}$/);
  });

  it('shows 0.0.0 and no commit without either', () => {
    expect(buildInfo({ YATO_VERSION: '', YATO_COMMIT: '' }, git({}))).toEqual({ version: '0.0.0', commit: null });
  });
});

describe('runGit', () => {
  it('is null when git prints nothing or fails', () => {
    expect(runGit('tag --list no-such-tag-anywhere')).toBeNull();
    expect(runGit('no-such-command')).toBeNull();
  });
});
