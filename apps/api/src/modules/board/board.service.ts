import { Injectable } from '@nestjs/common';
import { Verdict } from '@yato/contract';
import { type Actor, isAdmin, isUser, requireAdmin, requireUser } from '../../common/actor.js';
import { hasDuplicates } from '../../common/collections.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { type PageInput, pageOf } from '../../common/pagination.js';
import { resolveWindow, type TimeWindow } from '../../common/time-window.js';
import { ProblemRepository } from '../problem/problem.repository.js';
import { UserRepository } from '../user/user.repository.js';
import { BoardRepository } from './board.repository.js';

export interface BoardInput {
  title: string;
  announce: string;
  startAt: string;
  endAt: string;
  allowJoin: boolean;
  usernames: string[];
  problems: { problemId: number; note: string }[];
}

/** Submissions count from `startAt` up to, but not including, `endAt`. */
function checkWindow({ startAt, endAt }: TimeWindow): void {
  if (endAt <= startAt) throw new BadRequestError('The scoreboard must end after it starts');
}

/**
 * Training scoreboards (the legacy "rank" pages): how a group of users is
 * doing on a set of problems between two dates. Unlike a contest there is no
 * registration flow or penalty — just best score and verdict per problem.
 */
@Injectable()
export class BoardService {
  constructor(
    private readonly boards: BoardRepository,
    private readonly problems: ProblemRepository,
    private readonly users: UserRepository,
  ) {}

  async list(input: PageInput) {
    const { rows, total } = await this.boards.list(input);
    const items = rows.map(({ board, users, problems }) => ({
      id: board.id,
      title: board.title,
      startAt: board.startAt.toISOString(),
      endAt: board.endAt.toISOString(),
      users,
      problems,
    }));
    return pageOf(items, total, input);
  }

  async get(actor: Actor, id: number) {
    const found = await this.boards.findById(id);
    if (!found) throw new NotFoundError('Scoreboard');
    const { board, owner } = found;
    const [members, problems] = await Promise.all([this.boards.listUsers(id), this.boards.listProblems(id, actor)]);
    const results = await this.boards.results(
      actor,
      members.map((u) => u.id),
      problems.map((p) => p.problemId),
      board.startAt,
      board.endAt,
    );
    const cellOf = new Map(results.map((r) => [`${r.userId}:${r.problemId}`, r]));

    const rows = members.map((user) => {
      const cells = problems.map((problem) => {
        const result = cellOf.get(`${user.id}:${problem.problemId}`);
        return { verdict: (result?.verdict ?? null) as Verdict | null, score: result?.score ?? 0 };
      });
      return {
        user,
        cells,
        score: cells.reduce((sum, cell) => sum + cell.score, 0),
        accepted: cells.filter((cell) => cell.verdict === Verdict.AC).length,
      };
    });
    rows.sort((a, b) => b.score - a.score || b.accepted - a.accepted || a.user.id - b.user.id);

    return {
      id: board.id,
      title: board.title,
      startAt: board.startAt.toISOString(),
      endAt: board.endAt.toISOString(),
      owner,
      announce: board.announce,
      allowJoin: board.allowJoin,
      canManage: isAdmin(actor),
      canJoin: isUser(actor) && board.allowJoin && !members.some((u) => u.id === actor.id),
      problems,
      rows,
    };
  }

  async create(actor: Actor, input: BoardInput): Promise<{ id: number }> {
    requireAdmin(actor);
    const { usernames, problems, startAt, endAt, ...fields } = input;
    const { window } = resolveWindow({ startAt, endAt });
    checkWindow(window);
    const userIds = await this.checkMembers(usernames, problems);
    const id = await this.boards.create({ ...fields, ...window, ownerId: actor.id }, { userIds, problems });
    return { id };
  }

  async update(actor: Actor, id: number, input: Partial<BoardInput>): Promise<void> {
    requireAdmin(actor);
    const found = await this.boards.findById(id);
    if (!found) throw new NotFoundError('Scoreboard');
    const { usernames, problems, startAt, endAt, ...fields } = input;
    const { patch, window } = resolveWindow({ startAt, endAt }, found.board);
    checkWindow(window);
    const userIds = await this.checkMembers(usernames, problems ?? []);
    await this.boards.update(id, { ...fields, ...patch }, { userIds, problems });
  }

  private async checkMembers(
    usernames: string[] | undefined,
    problems: { problemId: number }[],
  ): Promise<number[] | undefined> {
    if (usernames && hasDuplicates(usernames.map((username) => username.toLowerCase()))) {
      throw new BadRequestError('A user is listed twice');
    }
    if (hasDuplicates(problems.map((p) => p.problemId))) throw new BadRequestError('A problem is listed twice');
    let userIds: number[] | undefined;
    if (usernames) {
      const found = await this.users.findByUsernames(usernames);
      const byUsername = new Map(found.map((user): [string, number] => [user.username.toLowerCase(), user.id]));
      const missingUser = usernames.find((username) => !byUsername.has(username.toLowerCase()));
      if (missingUser !== undefined) throw new BadRequestError(`User ${missingUser} does not exist`);
      userIds = usernames.map((username) => byUsername.get(username.toLowerCase())!);
    }
    const [missingProblem] = await this.problems.missingIds(problems.map((p) => p.problemId));
    if (missingProblem !== undefined) throw new BadRequestError(`Problem ${missingProblem} does not exist`);
    return userIds;
  }

  async join(actor: Actor, id: number): Promise<void> {
    requireUser(actor);
    const found = await this.boards.findById(id);
    if (!found) throw new NotFoundError('Scoreboard');
    if (!found.board.allowJoin) throw new ForbiddenError('This scoreboard does not accept new members');
    await this.boards.addUser(id, actor.id);
  }
}
