import { AccessLevel, ContestProblemState, LANGUAGES, Language, ScoreMode, UserLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { actor, admin, fake, guest, root, user } from '../../testing/fixtures.js';
import type { ContestRepository } from '../contest/contest.repository.js';
import type { ContestEntry } from '../contest/grants.js';
import type { SubmissionRepository } from '../submission/submission.repository.js';
import type { ProblemRepository } from './problem.repository.js';
import { ProblemService } from './problem.service.js';

const owner = { id: admin.id, username: admin.username, level: admin.level };
const problem = (contentAccess: number, submitOpen: boolean) => ({ id: 7, contentAccess, submitOpen });
const running: ContestEntry = {
  endAt: new Date(Date.now() + 3_600_000),
  problemState: ContestProblemState.NORMAL,
  languages: [],
  submitCooldownSec: null,
  problemId: 7,
  variantProblemIds: [7],
  host: null,
};

function service(found: ReturnType<typeof problem> | undefined, entries?: ContestEntry[]) {
  const problems = fake<ProblemRepository>({ findById: async () => (found ? { problem: found, owner } : undefined) });
  // Without `entries` the contest repository must not be consulted at all:
  // guests and accounts that may not submit never need it for a visible problem.
  const contests = fake<ContestRepository>(entries ? { entriesFor: async () => entries } : {});
  return new ProblemService(problems, fake<SubmissionRepository>({}), contests);
}

describe('ProblemService.access', () => {
  it('opens a public, open problem to everyone, but only users may submit', async () => {
    await expect(service(problem(AccessLevel.OPEN, true)).access(guest, 7)).resolves.toMatchObject({
      canSubmit: false,
      canEdit: false,
    });
    await expect(service(problem(AccessLevel.OPEN, true), []).access(user, 7)).resolves.toMatchObject({
      canSubmit: true,
      canEdit: false,
      languages: LANGUAGES,
    });
  });

  it('keeps unverified and banned accounts from submitting', async () => {
    const open = service(problem(AccessLevel.OPEN, true));
    await expect(open.access(actor(9, UserLevel.UNVERIFIED), 7)).resolves.toMatchObject({ canSubmit: false });
  });

  it('closes submissions to a public problem unless a contest opens them', async () => {
    await expect(service(problem(AccessLevel.OPEN, false), []).access(user, 7)).resolves.toMatchObject({
      canSubmit: false,
    });
    await expect(service(problem(AccessLevel.OPEN, false), [running]).access(user, 7)).resolves.toMatchObject({
      canSubmit: true,
    });
  });

  it('hides a hidden problem from users who are not in a contest with it', async () => {
    await expect(service(problem(AccessLevel.HIDDEN, false), []).access(user, 7)).rejects.toThrow(ForbiddenError);
  });

  it('shows a hidden problem to contest participants, who may submit while the contest runs', async () => {
    await expect(service(problem(AccessLevel.HIDDEN, false), [running]).access(user, 7)).resolves.toMatchObject({
      canSubmit: true,
      canEdit: false,
    });
  });

  it('lets the owner and higher ranks edit a hidden problem, but not a peer', async () => {
    await expect(service(problem(AccessLevel.HIDDEN, false), []).access(admin, 7)).resolves.toMatchObject({
      canEdit: true,
      canSubmit: true,
    });
    await expect(service(problem(AccessLevel.HIDDEN, false), []).access(root, 7)).resolves.toMatchObject({
      canEdit: true,
    });
    const peer = actor(5, UserLevel.ADMIN);
    await expect(service(problem(AccessLevel.HIDDEN, false), []).access(peer, 7)).rejects.toThrow(ForbiddenError);
  });

  it("limits a running contest's participants to its languages, even on a problem open to all", async () => {
    const restricted = { ...running, languages: [Language.CPP23, Language.CPP] };
    await expect(service(problem(AccessLevel.OPEN, true), [restricted]).access(user, 7)).resolves.toMatchObject({
      canSubmit: true,
      languages: [Language.CPP, Language.CPP23],
    });
  });

  it('passes on the submission cooldowns of the running contests', async () => {
    await expect(
      service(problem(AccessLevel.OPEN, true), [{ ...running, submitCooldownSec: 15 }]).access(user, 7),
    ).resolves.toMatchObject({ cooldowns: [15] });
  });

  it('closes submissions when the running contests have no language in common', async () => {
    const entries = [
      { ...running, languages: [Language.C] },
      { ...running, languages: [Language.PYTHON3] },
    ];
    await expect(service(problem(AccessLevel.OPEN, true), entries).access(user, 7)).resolves.toMatchObject({
      canSubmit: false,
      languages: [],
    });
  });

  it('reports a missing problem', async () => {
    await expect(service(undefined).access(user, 7)).rejects.toThrow(NotFoundError);
  });
});

describe('ProblemService.editable', () => {
  it('takes an administrator who can see the problem', async () => {
    await expect(service(problem(AccessLevel.OPEN, true)).editable(user, 7)).rejects.toThrow(ForbiddenError);
    await expect(service(problem(AccessLevel.HIDDEN, true)).editable(actor(5, UserLevel.ADMIN), 7)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(service(problem(AccessLevel.HIDDEN, true)).editable(admin, 7)).resolves.toBeDefined();
  });
});

describe('ProblemService.get', () => {
  const withChecker = (checker: string, entries: ContestEntry[] = []) => {
    const found = {
      ...problem(AccessLevel.OPEN, true),
      checker,
      strictOutput: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const problems = fake<ProblemRepository>({
      findById: async () => ({ problem: found, owner }),
      countTestcases: async () => 0,
    });
    const contests = fake<ContestRepository>({ entriesFor: async () => entries });
    return new ProblemService(problems, fake<SubmissionRepository>({}), contests);
  };

  it('tells everyone a problem has a checker, but shows its source to editors only', async () => {
    const service = withChecker('int main() {}');
    expect(await service.get(user, 7)).toMatchObject({ hasChecker: true, checker: '', canEdit: false });
    expect(await service.get(admin, 7)).toMatchObject({ hasChecker: true, checker: 'int main() {}', canEdit: true });
  });

  it('tells everyone whether output must match exactly', async () => {
    expect(await withChecker('').get(user, 7)).toMatchObject({ strictOutput: true });
  });

  it('reports no checker for problems without one', async () => {
    expect(await withChecker('').get(admin, 7)).toMatchObject({ hasChecker: false, checker: '' });
  });

  it('lists the languages the viewer may submit in', async () => {
    expect(await withChecker('').get(user, 7)).toMatchObject({ languages: LANGUAGES });
    const restricted = withChecker('', [{ ...running, languages: [Language.PYTHON3] }]);
    expect(await restricted.get(user, 7)).toMatchObject({ languages: [Language.PYTHON3] });
  });
});

describe('ProblemService tags', () => {
  const page = { page: 1, pageSize: 20 };
  const row = { id: 7, title: 'Sum', contentAccess: AccessLevel.OPEN, tags: ['dp'] };
  const listing = () => {
    const calls: unknown[] = [];
    const problems = fake<ProblemRepository>({
      listVisible: async (...args: unknown[]) => {
        calls.push(args[2]);
        return { rows: [row], total: 1 };
      },
    });
    const submissions = fake<SubmissionRepository>({
      countersFor: async () => new Map(),
      bestVerdicts: async () => new Map(),
    });
    return { calls, service: new ProblemService(problems, submissions, fake<ContestRepository>({})) };
  };

  it('refuses a tag filter from anyone but an administrator', async () => {
    await expect(listing().service.list(user, { ...page, tags: ['dp'] })).rejects.toThrow(ForbiddenError);
  });

  it('hides tags from users, and searches only titles for them', async () => {
    const { calls, service } = listing();
    const { items } = await service.list(user, { ...page, search: 'dp' });
    expect(items[0]?.tags).toEqual([]);
    expect(calls[0]).toMatchObject({ search: 'dp', searchTags: false });
  });

  it('shows tags to administrators, and searches tags too', async () => {
    const { calls, service } = listing();
    const { items } = await service.list(admin, { ...page, search: 'dp', tags: ['dp'] });
    expect(items[0]?.tags).toEqual(['dp']);
    expect(calls[0]).toEqual({ search: 'dp', tags: ['dp'], searchTags: true });
  });

  it("gives a problem's tags to administrators only", async () => {
    const found = {
      ...problem(AccessLevel.OPEN, true),
      checker: '',
      tags: ['dp'],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const problems = fake<ProblemRepository>({
      findById: async () => ({ problem: found, owner }),
      countTestcases: async () => 0,
    });
    const service = new ProblemService(
      problems,
      fake<SubmissionRepository>({}),
      fake<ContestRepository>({ entriesFor: async () => [] }),
    );
    expect(await service.get(user, 7)).toMatchObject({ tags: [] });
    expect(await service.get(admin, 7)).toMatchObject({ tags: ['dp'] });
  });

  it('lists tags and finds problems for administrators only', async () => {
    const found = [{ ...row, shared: 1 }];
    let limit = 0;
    const problems = fake<ProblemRepository>({
      tagCounts: async () => [{ tag: 'dp', problems: 3 }],
      find: async (_actor: unknown, _input: unknown, n: number) => {
        limit = n;
        return found;
      },
    });
    const service = new ProblemService(problems, fake<SubmissionRepository>({}), fake<ContestRepository>({}));
    await expect(service.tags(user)).rejects.toThrow(ForbiddenError);
    await expect(service.find(user, { query: 'sum' })).rejects.toThrow(ForbiddenError);
    expect(await service.tags(admin)).toEqual([{ tag: 'dp', problems: 3 }]);
    expect(await service.find(admin, { like: [7] })).toEqual(found);
    expect(limit).toBe(20);
  });
});

describe('ProblemService.create', () => {
  it('starts a new problem as a hidden draft', async () => {
    const created: unknown[] = [];
    const problems = fake<ProblemRepository>({
      create: async (_ownerId: number, data: unknown) => {
        created.push(data);
        return 8;
      },
    });
    const problemService = new ProblemService(problems, fake<SubmissionRepository>({}), fake<ContestRepository>({}));
    await problemService.create(admin, 'Sum');
    expect(created).toEqual([{ title: 'Sum', contentAccess: AccessLevel.HIDDEN, codeviewAccess: AccessLevel.HIDDEN }]);
  });
});

describe('ProblemService.update', () => {
  const editing = (stored: {
    scoreMode: string;
    subtasks: { name: string; points: number; testcases: string[] }[];
  }) => {
    const patches: unknown[] = [];
    const problems = fake<ProblemRepository>({
      findById: async () => ({ problem: { ...problem(AccessLevel.HIDDEN, false), ...stored }, owner }),
      update: async (_id: number, patch: unknown) => void patches.push(patch),
    });
    return {
      patches,
      service: new ProblemService(problems, fake<SubmissionRepository>({}), fake<ContestRepository>({})),
    };
  };

  it('refuses subtask scoring without subtasks', async () => {
    const { service: problemService } = editing({ scoreMode: ScoreMode.AVERAGE, subtasks: [] });
    await expect(problemService.update(admin, 7, { scoreMode: ScoreMode.GROUP_MIN })).rejects.toThrow(BadRequestError);
  });

  it('refuses to remove the last subtask while subtask scoring is on', async () => {
    const { service: problemService } = editing({
      scoreMode: ScoreMode.GROUP_MIN,
      subtasks: [{ name: 'All', points: 100, testcases: ['*'] }],
    });
    await expect(problemService.update(admin, 7, { subtasks: [] })).rejects.toThrow(BadRequestError);
  });

  it('accepts subtask scoring together with its subtasks', async () => {
    const { service: problemService, patches } = editing({ scoreMode: ScoreMode.AVERAGE, subtasks: [] });
    const patch = {
      scoreMode: ScoreMode.GROUP_MIN,
      subtasks: [{ name: 'All', points: 100, testcases: ['*'] }],
    };
    await problemService.update(admin, 7, patch);
    expect(patches).toEqual([patch]);
  });
});

describe('ProblemService.update interactor', () => {
  const stored = (checker: string, interactive = false) => ({
    ...problem(AccessLevel.HIDDEN, false),
    checker,
    interactive,
    scoreMode: ScoreMode.AVERAGE,
    subtasks: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const interactiveService = (found: object) => {
    const patches: unknown[] = [];
    const problems = fake<ProblemRepository>({
      findById: async () => ({ problem: found, owner }),
      countTestcases: async () => 0,
      update: async (_id: number, patch: unknown) => void patches.push(patch),
    });
    return {
      patches,
      service: new ProblemService(
        problems,
        fake<SubmissionRepository>({}),
        fake<ContestRepository>({ entriesFor: async () => [] }),
      ),
    };
  };

  it("refuses an interactive problem without its interactor's source", async () => {
    const { service: problemService, patches } = interactiveService(stored(''));
    await expect(problemService.update(admin, 7, { interactive: true })).rejects.toThrow(
      "An interactive problem needs its interactor's source",
    );
    expect(patches).toEqual([]);
  });

  it('saves an interactive problem together with its interactor', async () => {
    const { service: problemService, patches } = interactiveService(stored(''));
    const patch = { interactive: true, checker: 'int main() {}' };
    await problemService.update(admin, 7, patch);
    expect(patches).toEqual([patch]);
  });

  it('returns whether a problem is interactive', async () => {
    const { service: problemService } = interactiveService(stored('int main() {}', true));
    expect(await problemService.get(admin, 7)).toMatchObject({ interactive: true });
  });
});

describe('ProblemService PDF statement', () => {
  const stored = (statementPdf: string | null) => ({
    ...problem(AccessLevel.HIDDEN, false),
    statementPdf,
    scoreMode: ScoreMode.AVERAGE,
    subtasks: [],
    checker: '',
    strictOutput: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const pdfService = (found: ReturnType<typeof stored>, hasAttachment = true) => {
    const patches: unknown[] = [];
    const checks: unknown[] = [];
    const problems = fake<ProblemRepository>({
      findById: async () => ({ problem: found, owner }),
      countTestcases: async () => 0,
      hasAttachment: async (...args: unknown[]) => {
        checks.push(args);
        return hasAttachment;
      },
      update: async (_id: number, patch: unknown) => void patches.push(patch),
    });
    const contests = fake<ContestRepository>({ entriesFor: async () => [] });
    return {
      checks,
      patches,
      service: new ProblemService(problems, fake<SubmissionRepository>({}), contests),
    };
  };

  it('accepts an existing PDF attachment as the statement, whatever the extension case', async () => {
    const { patches, service } = pdfService(stored(null));
    await service.update(admin, 7, { statementPdf: 'Statement.PDF' });
    expect(patches).toEqual([{ statementPdf: 'Statement.PDF' }]);
  });

  it('refuses an attachment that is not a PDF', async () => {
    const { checks, service } = pdfService(stored(null));
    await expect(service.update(admin, 7, { statementPdf: 'figure.png' })).rejects.toThrow(BadRequestError);
    expect(checks).toEqual([]);
  });

  it('refuses a PDF that is not one of the problem attachments', async () => {
    const { service } = pdfService(stored(null), false);
    await expect(service.update(admin, 7, { statementPdf: 'missing.pdf' })).rejects.toThrow(BadRequestError);
  });

  it('shows the Markdown statement again with null, without checking attachments', async () => {
    const { checks, patches, service } = pdfService(stored('s.pdf'));
    await service.update(admin, 7, { statementPdf: null });
    expect(patches).toEqual([{ statementPdf: null }]);
    expect(checks).toEqual([]);
  });

  it('reports the PDF statement with the problem', async () => {
    expect(await pdfService(stored('s.pdf')).service.get(admin, 7)).toMatchObject({ statementPdf: 's.pdf' });
  });
});
