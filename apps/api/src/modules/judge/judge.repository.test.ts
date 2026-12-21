import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../testing/database.js';
import { JudgeRepository } from './judge.repository.js';

const db = useTestDatabase();
const repository = () => new JudgeRepository(db());

describe('JudgeRepository.touch', () => {
  it('records the languages the judge reports', async () => {
    const judge = await repository().create('one', 'hash');
    await repository().touch(judge.id, { languages: ['c', 'cpp'] });
    expect((await repository().findByName('one'))?.languages).toEqual(['c', 'cpp']);
  });

  it('keeps the known languages when the judge reports none', async () => {
    const judge = await repository().create('one', 'hash');
    await repository().touch(judge.id, { languages: ['c'] });
    await repository().touch(judge.id);
    const row = await repository().findByName('one');
    expect({ languages: row?.languages, seen: row?.lastSeenAt instanceof Date }).toEqual({
      languages: ['c'],
      seen: true,
    });
  });
});

describe('JudgeRepository.touch toolchains', () => {
  const toolchains = [{ name: 'gcc', version: '15.2', standard: 'c++23' }];

  it('stores the latest manifest the judge reports', async () => {
    const judge = await repository().create('one', 'hash');
    await repository().touch(judge.id, { toolchains });
    expect((await repository().findByName('one'))?.toolchains).toEqual(toolchains);
  });

  it('preserves the stored manifest when a fetch omits it', async () => {
    const judge = await repository().create('one', 'hash');
    await repository().touch(judge.id, { languages: ['c'], toolchains });
    await repository().touch(judge.id, { languages: ['cpp'] });
    expect((await repository().findByName('one'))?.toolchains).toEqual(toolchains);
  });
});

describe('JudgeRepository.touch variants', () => {
  it('JudgeRepository_touchWithoutVariants_KeepsThePreviousReport', async () => {
    const variants = [{ language: 'cpp' as const, toolchain: 'GCC', version: '14.2.0', compile: ['g++', 'main.cpp'] }];
    const judge = await repository().create('one', 'hash');
    await repository().touch(judge.id, { variants });
    await repository().touch(judge.id, { languages: ['cpp'] });
    expect((await repository().findByName('one'))?.variants).toEqual(variants);
  });
});

describe('JudgeRepository.setEnabled', () => {
  it('says whether the judge exists', async () => {
    const judge = await repository().create('one', 'hash');
    expect([await repository().setEnabled(judge.id, false), await repository().setEnabled(404, false)]).toEqual([
      true,
      false,
    ]);
  });
});

describe('JudgeRepository.delete', () => {
  it('says whether the judge existed', async () => {
    const judge = await repository().create('one', 'hash');
    expect([await repository().delete(judge.id), await repository().delete(judge.id)]).toEqual([true, false]);
  });
});

describe('JudgeRepository.findByTokenHash', () => {
  it('finds a judge by its new token after the token changes', async () => {
    const judge = await repository().create('one', 'old');
    await repository().setTokenHash(judge.id, 'new');
    expect([(await repository().findByTokenHash('new'))?.id, await repository().findByTokenHash('old')]).toEqual([
      judge.id,
      undefined,
    ]);
  });
});
