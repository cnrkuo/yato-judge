import { AccessLevel, ContestStyle, Language, ScoreMode } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { contestDetails, problemDetails } from './details';

const contest = {
  style: ContestStyle.IOI,
  penaltySec: 1200,
  languages: [] as Language[],
  submitCooldownSec: 30,
  freezeSec: 3600,
  participants: 2,
};

describe('contestDetails', () => {
  it('lists the rules, languages, cooldown, freeze and headcount', () => {
    expect(contestDetails(contest)).toEqual([
      ['Rules', 'IOI'],
      ['Languages', 'Any'],
      ['Cooldown', '30 s'],
      ['Freeze', 'Last 1 hour'],
      ['Participants', '2'],
    ]);
  });

  it('gives ICPC its penalty exactly as the scoreboard counts it, or none', () => {
    const rules = (penaltySec: number) =>
      new Map(contestDetails({ ...contest, style: ContestStyle.ICPC, penaltySec })).get('Rules');
    expect(rules(1200)).toBe('ICPC, 20 min penalty');
    expect(rules(90)).toBe('ICPC, 90 s penalty');
    expect(rules(0)).toBe('ICPC, no penalty');
  });

  it('says Any, None and 0 rather than leaving a fact out', () => {
    const plain = new Map(
      contestDetails({
        ...contest,
        languages: [Language.C, Language.CPP],
        submitCooldownSec: 0,
        freezeSec: 0,
        participants: 0,
      }),
    );
    expect(plain.get('Languages')).toBe('C, GCC C++17');
    expect(plain.get('Cooldown')).toBe('None');
    expect(plain.get('Freeze')).toBe('None');
    expect(plain.get('Participants')).toBe('0');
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
      ['Time limit', '1,000 ms'],
      ['Memory limit', '256 MB'],
      ['Scoring', 'Per testcase'],
      ['Checker', 'Exact match'],
    ]);
  });

  it('tells students when spaces and line breaks do not have to match', () => {
    expect(new Map(problemDetails({ ...problem, strictOutput: false })).get('Checker')).toBe('Standard');
  });

  it('calls an interactive problem interactive, whatever its output', () => {
    const interactive = new Map(
      problemDetails({ ...problem, interactive: true, hasChecker: true, strictOutput: true }),
    );
    expect(interactive.get('Checker')).toBe('Interactive');
  });

  it('names subtask scoring, a special judge, and a hidden statement', () => {
    const special = new Map(
      problemDetails({
        ...problem,
        scoreMode: ScoreMode.GROUP_MIN,
        hasChecker: true,
        contentAccess: AccessLevel.HIDDEN,
      }),
    );
    expect(special.get('Scoring')).toBe('Subtasks');
    expect(special.get('Checker')).toBe('Special judge');
    expect(special.get('Visibility')).toBe('Hidden');
  });
});
