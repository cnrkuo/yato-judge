/**
 * Shared domain enums of the API and the web client.
 *
 * Numeric values are kept identical to the legacy PHP implementation
 * (SkyOJ\Core\Permission\*, SkyOJ\Challenge\ResultCode, ...) so the
 * permission arithmetic and verdict ordering keep their meaning.
 */

export const UserLevel = {
  GUEST: 0,
  BANNED: 2,
  UNVERIFIED: 4,
  USER: 6,
  ADMIN: 8,
  ROOT: 100,
} as const;
export type UserLevel = (typeof UserLevel)[keyof typeof UserLevel];

/** The languages the web interface is offered in. English is the base. */
export const LOCALES = ['en', 'zh-TW'] as const;
export type Locale = (typeof LOCALES)[number];

/** A user's stored choice: one of `LOCALES`, or their browser's. */
export const LOCALE_PREFERENCES = ['auto', ...LOCALES] as const;
export type LocalePreference = (typeof LOCALE_PREFERENCES)[number];

/** A user's stored theme choice: the light or dark palette that `data-theme` selects, or the system's. */
export const THEME_PREFERENCES = ['auto', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** Minimum level a viewer must exceed to access an object they do not own. */
export const AccessLevel = {
  /** Everyone, including guests. */
  OPEN: -1,
  /** Administrators only. */
  ADMIN: 7,
  /** Owner and higher-ranked administrators only. */
  HIDDEN: 8,
} as const;
export type AccessLevel = (typeof AccessLevel)[keyof typeof AccessLevel];

/**
 * Verdict codes. A submission's overall verdict is the maximum of its
 * per-testcase verdicts, so the ordering is significant.
 */
export const Verdict = {
  Q: 0,
  JUDGING: 10,
  AC: 20,
  PE: 25,
  WA: 30,
  OLE: 35,
  RE: 40,
  TLE: 50,
  MLE: 60,
  RF: 65,
  CE: 70,
  JE: 80,
  /** Scoring failed (bad score configuration). */
  SE: 85,
} as const;
export type Verdict = (typeof Verdict)[keyof typeof Verdict];

export const VERDICT_LABEL: Record<Verdict, string> = {
  [Verdict.Q]: 'In Queue',
  [Verdict.JUDGING]: 'Judging',
  [Verdict.AC]: 'Accepted',
  [Verdict.PE]: 'Presentation Error',
  [Verdict.WA]: 'Wrong Answer',
  [Verdict.OLE]: 'Output Limit Exceeded',
  [Verdict.RE]: 'Runtime Error',
  [Verdict.TLE]: 'Time Limit Exceeded',
  [Verdict.MLE]: 'Memory Limit Exceeded',
  [Verdict.RF]: 'Restricted Function',
  [Verdict.CE]: 'Compile Error',
  [Verdict.JE]: 'Judge Error',
  [Verdict.SE]: 'Score Error',
};

export const VERDICT_SHORT: Record<Verdict, string> = {
  [Verdict.Q]: 'Q',
  [Verdict.JUDGING]: 'JUDGING',
  [Verdict.AC]: 'AC',
  [Verdict.PE]: 'PE',
  [Verdict.WA]: 'WA',
  [Verdict.OLE]: 'OLE',
  [Verdict.RE]: 'RE',
  [Verdict.TLE]: 'TLE',
  [Verdict.MLE]: 'MLE',
  [Verdict.RF]: 'RF',
  [Verdict.CE]: 'CE',
  [Verdict.JE]: 'JE',
  [Verdict.SE]: 'SE',
};

export const Language = {
  C: 'c',
  CPP: 'cpp',
  CPP23: 'cpp23',
  CLANG_C: 'clang-c',
  CLANG_CPP17: 'clang-cpp17',
  CLANG_CPP23: 'clang-cpp23',
  PYTHON3: 'py3',
  PYPY3: 'pypy3',
  JAVA: 'java',
  JAVA25: 'java25',
} as const;
export type Language = (typeof Language)[keyof typeof Language];

export const LANGUAGE_LABEL: Record<Language, string> = {
  c: 'GCC C (gcc -std=c11 -O2)',
  cpp: 'GCC C++17 (g++ -std=gnu++17 -O2)',
  cpp23: 'GCC C++23 (g++ -std=gnu++23 -O2)',
  'clang-c': 'Clang C (clang -std=c11 -O2)',
  'clang-cpp17': 'Clang C++17 (clang++ -std=c++17 -stdlib=libc++ -O2)',
  'clang-cpp23': 'Clang C++23 (clang++ -std=c++23 -stdlib=libc++ -O2)',
  py3: 'Python 3',
  pypy3: 'PyPy3',
  java: 'Java 21 (OpenJDK)',
  java25: 'Java 25 (OpenJDK)',
};

/** Every language, in the order menus list them. */
export const LANGUAGES: readonly Language[] = Object.values(Language);

/** "C++17 (g++ -std=c++17 -O2)" → "C++17": the language without its compiler command. */
export const languageName = (language: Language): string => LANGUAGE_LABEL[language].split(' (')[0] ?? language;

export const ScoreMode = {
  /** 100 × accepted / total testcases. */
  AVERAGE: 'average',
  /** Subtasks: each group scores `min(testcase score) × group score`. */
  GROUP_MIN: 'group_min',
} as const;
export type ScoreMode = (typeof ScoreMode)[keyof typeof ScoreMode];

export const ContestStyle = {
  ICPC: 'icpc',
  IOI: 'ioi',
} as const;
export type ContestStyle = (typeof ContestStyle)[keyof typeof ContestStyle];

export const RegisterType = {
  /** Only administrators can add participants. */
  CLOSED: 0,
  /** Any logged-in user is accepted immediately. */
  OPEN: 1,
  /** Registration stays pending until an administrator approves it. */
  PERMIT_REQUIRED: 2,
  /** Accepted immediately when the contest password matches. */
  PASSWORD: 3,
} as const;
export type RegisterType = (typeof RegisterType)[keyof typeof RegisterType];

export const TeamState = {
  NOT_REGISTERED: 0,
  PENDING: 1,
  ACCEPTED: 2,
  /** Participates but is not listed on the scoreboard for others. */
  HIDDEN: 3,
  REJECTED: 4,
  UNOFFICIAL: 5,
  DROPPED: 99,
} as const;
export type TeamState = (typeof TeamState)[keyof typeof TeamState];

/** Team states that are allowed to take part in a contest. */
export const PARTICIPATING_STATES: readonly TeamState[] = [TeamState.ACCEPTED, TeamState.HIDDEN, TeamState.UNOFFICIAL];

export const ContestProblemState = {
  HIDDEN: 0,
  NORMAL: 1,
  /** Statement is visible but submissions are closed. */
  READONLY: 2,
} as const;
export type ContestProblemState = (typeof ContestProblemState)[keyof typeof ContestProblemState];

export const ContestPhase = {
  PREPARING: 'preparing',
  RUNNING: 'running',
  ENDED: 'ended',
} as const;
export type ContestPhase = (typeof ContestPhase)[keyof typeof ContestPhase];

export const CODE_MAX_LENGTH = 100_000;
/** Largest attachment allowed, whether uploaded directly or carried in a package. */
export const ATTACHMENT_MAX_BYTES = 32 * 1024 * 1024;
/** Longest problem statement, in characters, whether edited or imported from a package. */
export const STATEMENT_MAX_LENGTH = 200_000;
/** The longest submission cooldown a contest may set, in seconds. */
export const SUBMIT_COOLDOWN_MAX_SEC = 3600;
/** How much of each testdata file a testcase preview shows, in bytes; the rest is downloaded. */
export const TESTDATA_PREVIEW_BYTES = 64 * 1024;
/** Longest self-introduction on a profile, in characters. */
export const INTRODUCTION_MAX_LENGTH = 2000;
