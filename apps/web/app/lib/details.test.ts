import { AccessLevel, ContestStyle, type LanguageFamily, ScoreMode } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import type { Fact } from '~/ui';
import { contestDetails, problemDetails, problemSummary } from './details';

const byLabel = (facts: Fact[]) => new Map(facts.map(([label, value]) => [label, value] as const));

const contest = {
  style: ContestStyle.IOI,
  penaltySec: 1200,
  languages: [] as LanguageFamily[],
  cppReference: false,
  submitCooldownSec: 30,
  freezeSec: 3600,
  participants: 2,
};

describe('contestDetails', () => {
  it('lists the rules, languages, cooldown, freeze and headcount', () => {
    expect(contestDetails(contest)).toEqual([
      ['Rules', 'IOI'],
      ['Languages', 'Any'],
      ['C++ reference', 'Not allowed'],
      ['Cooldown', '30 s', { mono: true }],
      ['Freeze', 'Last 1 hour'],
      ['Participants', '2', { mono: true }],
    ]);
  });

  it('marks the quantities for the mono face, and nothing else', () => {
    const styles = new Map(contestDetails(contest).map(([label, , style]) => [label, style] as const));
    expect(['Rules', 'Languages', 'Freeze'].map((label) => styles.get(label))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('gives ICPC its penalty exactly as the scoreboard counts it, or none', () => {
    const rules = (penaltySec: number) =>
      byLabel(contestDetails({ ...contest, style: ContestStyle.ICPC, penaltySec })).get('Rules');
    expect(rules(1200)).toBe('ICPC, 20 min penalty');
    expect(rules(90)).toBe('ICPC, 90 s penalty');
    expect(rules(0)).toBe('ICPC, no penalty');
  });

  it('says so when participants may read the C++ reference', () => {
    expect(byLabel(contestDetails({ ...contest, cppReference: true })).get('C++ reference')).toBe('Allowed');
  });

  it('says Any, None and 0 rather than leaving a fact out', () => {
    const facts = contestDetails({
      ...contest,
      languages: ['c', 'cpp'],
      submitCooldownSec: 0,
      freezeSec: 0,
      participants: 0,
    });
    const plain = byLabel(facts);
    expect(plain.get('Languages')).toBe('C, C++');
    expect(plain.get('Cooldown')).toBe('None');
    expect(plain.get('Freeze')).toBe('None');
    expect(plain.get('Participants')).toBe('0');
    expect(facts.find(([label]) => label === 'Cooldown')?.[2]).toBeUndefined();
  });
});

describe('problemDetails', () => {
  const problem = {
    timeLimitMs: 1000,
    memoryLimitKb: 262_144,
    scoreMode: ScoreMode.AVERAGE,
    hasChecker: false,
    strictOutput: true,
    contentAccess: AccessLevel.OPEN,
    interactive: false,
  };

  it('lists the limits, scoring and checker', () => {
    expect(problemDetails(problem)).toEqual([
      ['Time limit', '1,000 ms', { mono: true }],
      ['Memory limit', '256 MB', { mono: true }],
      ['Scoring', 'Per testcase'],
      ['Checker', 'Exact match'],
    ]);
  });

  it('marks the limits for the mono face, and nothing else', () => {
    const styles = new Map(problemDetails(problem).map(([label, , style]) => [label, style] as const));
    expect(['Scoring', 'Checker'].map((label) => styles.get(label))).toEqual([undefined, undefined]);
  });

  it('tells students when spaces and line breaks do not have to match', () => {
    expect(byLabel(problemDetails({ ...problem, strictOutput: false })).get('Checker')).toBe('Standard');
  });

  it('calls an interactive problem interactive, whatever its output', () => {
    const interactive = byLabel(
      problemDetails({ ...problem, interactive: true, hasChecker: true, strictOutput: true }),
    );
    expect(interactive.get('Checker')).toBe('Interactive');
  });

  it('names subtask scoring, a special judge, and a hidden statement', () => {
    const hidden = problemDetails({
      ...problem,
      scoreMode: ScoreMode.GROUP_MIN,
      hasChecker: true,
      contentAccess: AccessLevel.HIDDEN,
    });
    const special = byLabel(hidden);
    expect(special.get('Scoring')).toBe('Subtasks');
    expect(special.get('Checker')).toBe('Special judge');
    expect(special.get('Visibility')).toBe('Hidden');
    expect(hidden.find(([label]) => label === 'Visibility')?.[2]).toBeUndefined();
  });
});

describe('problemSummary', () => {
  const problem = {
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    scoreMode: ScoreMode.AVERAGE,
    hasChecker: false,
    interactive: false,
    strictOutput: false,
  };

  it('gives the limits, the scoring and the checker on one line', () => {
    expect(problemSummary(problem)).toBe('1,000 ms · 256 MB · Per testcase · Standard checker');
  });

  it.each([
    [{ interactive: true, hasChecker: true }, 'Interactive'],
    [{ hasChecker: true }, 'Special judge'],
    [{ strictOutput: true }, 'Exact match'],
  ])('names the checker as the Details card does, but for the standard one: %o', (given, checker) => {
    expect(problemSummary({ ...problem, ...given, scoreMode: ScoreMode.GROUP_MIN })).toBe(
      `1,000 ms · 256 MB · Subtasks · ${checker}`,
    );
  });
});
