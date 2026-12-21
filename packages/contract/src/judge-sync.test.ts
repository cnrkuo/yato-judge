import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Language, Verdict } from './enums.js';
import { JudgeTaskSchema, JudgeVariantSchema } from './schemas.js';

/**
 * The Go judge cannot import this package, so the values it shares with
 * the API are checked against its sources here.
 */
const judgeSource = (file: string) => readFileSync(new URL(`../../../judge/internal/${file}`, import.meta.url), 'utf8');

describe('the judge machine agrees with the contract', () => {
  it('uses the same verdict codes', () => {
    const source = judgeSource('judge/judge.go');
    const judge = Object.fromEntries(
      [...source.matchAll(/^\t(\w+)\s+Verdict = (\d+)$/gm)].map(([, name, code]) => [name, Number(code)]),
    );
    expect(judge).toEqual({
      Accepted: Verdict.AC,
      PresentationError: Verdict.PE,
      WrongAnswer: Verdict.WA,
      OutputLimitExceeded: Verdict.OLE,
      RuntimeError: Verdict.RE,
      TimeLimitExceeded: Verdict.TLE,
      MemoryLimitExceeded: Verdict.MLE,
      RestrictedFunction: Verdict.RF,
      CompileError: Verdict.CE,
      JudgeError: Verdict.JE,
    });
  });

  it('reads every field of a task the API hands out', () => {
    const shape = JudgeTaskSchema.json as { required?: { key: string }[]; optional?: { key: string }[] };
    const keys = [...(shape.required ?? []), ...(shape.optional ?? [])].map(({ key }) => key);
    expect(keys).toContain('strictOutput');
    // encoding/json reads them by their struct tags.
    const types = judgeSource('judge/judge.go');
    for (const key of keys) expect(types, key).toContain(`json:"${key}"`);
  });

  it('reports every field of a variant the API reads', () => {
    const shape = JudgeVariantSchema.json as { required?: { key: string }[]; optional?: { key: string }[] };
    const keys = [...(shape.required ?? []), ...(shape.optional ?? [])].map(({ key }) => key);
    expect(keys.sort()).toEqual(['compile', 'language', 'toolchain', 'version']);
    const types = judgeSource('judge/judge.go');
    for (const key of keys) expect(types, key).toMatch(new RegExp(`json:"${key}[",]`));
  });

  it('ships a toolchain for every language a submission may use, and no others', () => {
    const defaults = /func DefaultLanguages\(\)[^{]*\{([\s\S]*?)\n\}/.exec(judgeSource('config/config.go'))?.[1] ?? '';
    const judgeLanguages = [...defaults.matchAll(/^\t\t"([\w-]+)":\s*\{/gm)].map(([, id]) => id);
    expect(judgeLanguages.sort()).toEqual(Object.values(Language).sort());
  });
});
