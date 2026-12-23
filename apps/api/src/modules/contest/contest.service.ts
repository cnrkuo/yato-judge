import { Injectable } from '@nestjs/common';
import {
  ContestPhase,
  ContestProblemState,
  type ContestStyle,
  hostNumber,
  LANGUAGE_FAMILIES,
  type LanguageFamily,
  PARTICIPATING_STATES,
  RegisterType,
  TeamState,
} from '@yato/contract';
import { type Actor, isAdmin, requireAdmin, requireUser, satisfies } from '../../common/actor.js';
import { hasDuplicates } from '../../common/collections.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { type PageInput, pageOf } from '../../common/pagination.js';
import { resolveWindow, type TimeWindow } from '../../common/time-window.js';
import { config } from '../../config.js';
import { AuthLimits } from '../auth/auth-limits.js';
import { ProblemRepository } from '../problem/problem.repository.js';
import { SubmissionRepository } from '../submission/submission.repository.js';
import { UserRepository } from '../user/user.repository.js';
import { type ContestProblemInput, ContestRepository, type ContestRow } from './contest.repository.js';
import { buildScoreboard } from './scoreboard.js';
import { slotsOf, variantOf } from './variants.js';

export interface ContestInput {
  title: string;
  description: string;
  style: ContestStyle;
  startAt: string;
  endAt: string;
  registerType: RegisterType;
  registerPassword: string;
  freezeSec: number;
  penaltySec: number;
  /** Languages participants may submit in, each with all its variants; empty for any. */
  languages: LanguageFamily[];
  /** Whether participants may read the site's copy of cppreference while the contest runs. */
  cppReference: boolean;
  /** Seconds between a participant's submissions while it runs; null for the site's default. */
  submitCooldownSec: number | null;
  problems: ContestProblemInput[];
}

const isParticipating = (state: number) => PARTICIPATING_STATES.includes(state as TeamState);

/** Stores allowed languages without repeats, in menu order. */
const normalizeLanguages = (languages: readonly LanguageFamily[]): LanguageFamily[] =>
  LANGUAGE_FAMILIES.map((family) => family.id).filter((id) => languages.includes(id));

function checkWindow({ startAt, endAt }: TimeWindow): void {
  if (endAt <= startAt) throw new BadRequestError('The contest must end after it starts');
}

export function phaseOf(contest: Pick<ContestRow, 'startAt' | 'endAt'>, now: Date): ContestPhase {
  if (now < contest.startAt) return ContestPhase.PREPARING;
  return now < contest.endAt ? ContestPhase.RUNNING : ContestPhase.ENDED;
}

@Injectable()
export class ContestService {
  constructor(
    private readonly contests: ContestRepository,
    private readonly problems: ProblemRepository,
    private readonly submissions: SubmissionRepository,
    private readonly users: UserRepository,
    private readonly limits: AuthLimits,
  ) {}

  private async load(id: number) {
    const found = await this.contests.findById(id);
    if (!found) throw new NotFoundError('Contest');
    return found;
  }

  private summarize(contest: ContestRow, participants: number, now: Date) {
    return {
      id: contest.id,
      title: contest.title,
      style: contest.style as ContestStyle,
      startAt: contest.startAt.toISOString(),
      endAt: contest.endAt.toISOString(),
      phase: phaseOf(contest, now),
      registerType: contest.registerType as RegisterType,
      participants,
    };
  }

  async list(input: PageInput) {
    const now = new Date();
    const { rows, total } = await this.contests.list(input);
    return pageOf(
      rows.map((row) => this.summarize(row.contest, row.participants, now)),
      total,
      input,
    );
  }

  async get(actor: Actor, id: number) {
    const now = new Date();
    const { contest, owner } = await this.load(id);
    const [registration, participants, problemRows] = await Promise.all([
      this.contests.registrationOf(id, actor.id),
      this.contests.listParticipants(id),
      this.contests.listProblems(id),
    ]);
    const myState = (registration?.state ?? TeamState.NOT_REGISTERED) as TeamState;
    const canManage = isAdmin(actor);
    // Participants get in once the contest has started; managers always do.
    const canEnter = canManage || (isParticipating(myState) && phaseOf(contest, now) !== ContestPhase.PREPARING);

    return {
      ...this.summarize(contest, participants.filter((p) => isParticipating(p.state)).length, now),
      owner,
      description: contest.description,
      freezeSec: contest.freezeSec,
      penaltySec: contest.penaltySec,
      languages: contest.languages as LanguageFamily[],
      cppReference: contest.cppReference,
      submitCooldownSec: contest.submitCooldownSec ?? config.submitIntervalSec,
      myState,
      canManage,
      canEnter,
      problems: canEnter
        ? this.problemsFor(problemRows, canManage, registration?.host ?? null).map((problem) => ({
            problemId: problem.problemId,
            tag: problem.tag,
            title: problem.title,
            state: problem.state,
            variant: problem.variant,
            variants: problem.variants,
            // Participants read every problem while the contest runs (see
            // `contestGrant`); otherwise only what they may read anyway.
            canOpen:
              (isParticipating(myState) && phaseOf(contest, now) === ContestPhase.RUNNING) ||
              satisfies(actor, { id: problem.ownerId, level: problem.ownerLevel }, problem.contentAccess),
          }))
        : [],
    };
  }

  /**
   * Managers see every problem, each numbered within its slot. Anyone else
   * sees one problem per slot: their host's variant, unless it is hidden.
   */
  private problemsFor(
    rows: Awaited<ReturnType<ContestRepository['listProblems']>>,
    manager: boolean,
    host: number | null,
  ) {
    const shown = (row: (typeof rows)[number], variant: number, variants: number) => ({
      ...row,
      state: row.state as ContestProblemState,
      variant,
      variants,
    });
    if (manager) {
      const slots = slotsOf(rows);
      return rows.map((row) => {
        const variants = slots.find((slot) => slot.tag === row.tag)?.variants ?? [row];
        return shown(row, variants.indexOf(row) + 1, variants.length);
      });
    }
    return slotsOf(rows).flatMap(({ variants }) => {
      const own = variantOf(variants, host);
      return own && own.state !== ContestProblemState.HIDDEN ? [shown(own, 1, 1)] : [];
    });
  }

  async settings(actor: Actor, id: number) {
    requireAdmin(actor);
    const { contest } = await this.load(id);
    const problems = await this.contests.listProblems(id);
    return {
      id: contest.id,
      title: contest.title,
      description: contest.description,
      style: contest.style as ContestStyle,
      startAt: contest.startAt.toISOString(),
      endAt: contest.endAt.toISOString(),
      registerType: contest.registerType as RegisterType,
      registerPassword: contest.registerPassword,
      freezeSec: contest.freezeSec,
      penaltySec: contest.penaltySec,
      languages: contest.languages as LanguageFamily[],
      cppReference: contest.cppReference,
      submitCooldownSec: contest.submitCooldownSec,
      problems: problems.map(({ problemId, tag, state }) => ({ problemId, tag, state: state as ContestProblemState })),
    };
  }

  async create(actor: Actor, input: ContestInput): Promise<{ id: number }> {
    requireAdmin(actor);
    const { problems, startAt, endAt, languages, ...fields } = input;
    const { window } = resolveWindow({ startAt, endAt });
    checkWindow(window);
    await this.checkProblems(actor, problems);
    const id = await this.contests.create(
      { ...fields, ...window, languages: normalizeLanguages(languages), ownerId: actor.id },
      problems,
    );
    return { id };
  }

  async update(actor: Actor, id: number, input: Partial<ContestInput>): Promise<void> {
    requireAdmin(actor);
    const { contest } = await this.load(id);
    const { problems, startAt, endAt, languages, ...fields } = input;
    const { patch, window } = resolveWindow({ startAt, endAt }, contest);
    checkWindow(window);
    if (problems) {
      const listed = (await this.contests.listProblems(id)).map((problem) => problem.problemId);
      await this.checkProblems(actor, problems, listed);
    }
    await this.contests.update(
      id,
      { ...fields, ...patch, ...(languages && { languages: normalizeLanguages(languages) }) },
      problems,
    );
  }

  /** A tag on several problems is a slot with variants: each participant gets one by their host number. */
  private async checkProblems(
    actor: Actor,
    problems: ContestProblemInput[],
    listed: readonly number[] = [],
  ): Promise<void> {
    if (hasDuplicates(problems.map((p) => p.problemId))) {
      throw new BadRequestError('A problem can only appear once in a contest');
    }
    // Problems the contest already lists are not checked again, so another
    // administrator can still edit a contest holding a problem only its owner
    // can see: the editor sends the whole list back on every save.
    const existing = new Set(listed);
    const added = problems.map((p) => p.problemId).filter((id) => !existing.has(id));
    const found = await this.problems.findByIds(added);
    const byId = new Map(found.map((row) => [row.problem.id, row]));
    const [missing] = added.filter((id) => !byId.has(id));
    if (missing !== undefined) throw new BadRequestError(`Problem ${missing} does not exist`);
    for (const id of added) {
      const row = byId.get(id)!;
      if (!satisfies(actor, row.owner, row.problem.contentAccess)) {
        throw new ForbiddenError(`You may not add problem ${id} to a contest: you cannot see it`);
      }
    }
  }

  async register(
    actor: Actor,
    id: number,
    password: string | undefined,
    address: string,
  ): Promise<{ state: TeamState }> {
    requireUser(actor);
    const { contest } = await this.load(id);
    if ((await this.contests.stateOf(id, actor.id)) !== undefined) {
      throw new ConflictError('You have already registered for this contest', {
        key: 'contest_already_registered',
        params: {},
      });
    }
    if (phaseOf(contest, new Date()) === ContestPhase.ENDED) {
      throw new ForbiddenError('This contest has ended', { key: 'contest_ended', params: {} });
    }

    let state: TeamState;
    switch (contest.registerType) {
      case RegisterType.OPEN:
        state = TeamState.ACCEPTED;
        break;
      case RegisterType.PERMIT_REQUIRED:
        state = TeamState.PENDING;
        break;
      case RegisterType.PASSWORD: {
        const admitted = await this.limits.admitContestPassword(address, actor.id, id);
        if (password !== contest.registerPassword) {
          throw new ForbiddenError('Wrong contest password', { key: 'contest_wrong_password', params: {} });
        }
        await this.limits.contestPasswordSucceeded(address, actor.id, id, admitted);
        state = TeamState.ACCEPTED;
        break;
      }
      default:
        throw new ForbiddenError('Registration is not open for this contest', {
          key: 'contest_registration_closed',
          params: {},
        });
    }
    await this.contests.setParticipant(id, actor.id, state);
    return { state };
  }

  async participants(actor: Actor, id: number) {
    requireAdmin(actor);
    await this.load(id);
    const rows = await this.contests.listParticipants(id);
    return rows.map((row) => ({
      user: { id: row.userId, username: row.username },
      state: row.state as TeamState,
      note: row.note,
      registeredAt: row.createdAt.toISOString(),
    }));
  }

  async setParticipant(actor: Actor, id: number, username: string, state: TeamState, note?: string): Promise<void> {
    requireAdmin(actor);
    await this.load(id);
    if (state === TeamState.NOT_REGISTERED) throw new BadRequestError('Invalid participant state');
    const user = await this.users.findByUsername(username);
    if (!user) throw new NotFoundError('User');
    await this.contests.setParticipant(id, user.id, state, note);
  }

  /**
   * Refuses unless the caller may read the site's copy of cppreference now:
   * administrators always, anyone else while a contest they take part in
   * runs and allows it.
   */
  async checkReferenceAccess(actor: Actor): Promise<void> {
    requireUser(actor);
    if (isAdmin(actor) || (await this.contests.referenceAllowed(actor.id, new Date()))) return;
    throw new ForbiddenError('The C++ reference is open only during a contest that allows it', {
      key: 'contest_reference_closed',
      params: {},
    });
  }

  /**
   * Scoreboard rules, as in the legacy system:
   * - Public, even to guests, from the moment the contest starts.
   * - Everyone except managers sees the frozen board: only submissions
   *   before the last `freezeSec` seconds count. It stays frozen after the
   *   contest ends, so results can be revealed at a ceremony; publish the
   *   final standings by setting the freeze to 0.
   * - Managers always see everything.
   * - HIDDEN teams appear only to managers and to themselves.
   * - Only submissions in the contest's allowed languages count. They are
   *   refused at submission time already; this also covers submissions from before
   *   their author registered, or before the allowed languages changed.
   */
  async scoreboard(actor: Actor, id: number, elapsedSec?: number) {
    const now = new Date();
    const { contest } = await this.load(id);
    const canManage = isAdmin(actor);
    if (!canManage && phaseOf(contest, now) === ContestPhase.PREPARING) {
      throw new ForbiddenError('The scoreboard opens when the contest starts', {
        key: 'contest_scoreboard_closed',
        params: {},
      });
    }

    const freezeAt = new Date(Math.max(contest.startAt.getTime(), contest.endAt.getTime() - contest.freezeSec * 1000));
    const frozenNow = !canManage && contest.freezeSec > 0 && now >= freezeAt;
    // What this viewer may see at all; a replay shows a moment within it.
    const limit = frozenNow ? freezeAt : contest.endAt;
    const asked = elapsedSec === undefined ? undefined : contest.startAt.getTime() + elapsedSec * 1000;
    const until = asked === undefined ? limit : new Date(Math.min(asked, limit.getTime()));
    const frozen = frozenNow && (asked === undefined || asked > freezeAt.getTime());

    const [problemRows, participantRows, registration] = await Promise.all([
      this.contests.listProblems(id),
      this.contests.listParticipants(id),
      this.contests.registrationOf(id, actor.id),
    ]);
    // Hidden problems still count as variants (they pick who gets which), but score nothing.
    const problems = problemRows.map((p) => ({ ...p, hidden: p.state === ContestProblemState.HIDDEN }));
    const users = participantRows
      .filter((p) => isParticipating(p.state))
      .filter((p) => p.state !== TeamState.HIDDEN || canManage || p.userId === actor.id)
      .map((p) => ({ id: p.userId, username: p.username, state: p.state, host: hostNumber(p.allowedNetworks) }));
    const submissions = await this.submissions.forScoreboard(
      actor,
      problems.filter((p) => !p.hidden).map((p) => p.problemId),
      users.map((u) => u.id),
      contest.startAt,
      until,
      contest.languages as LanguageFamily[],
    );

    const board = buildScoreboard(contest, problems, users, submissions);
    const viewerHost = registration?.host ?? null;
    return {
      style: contest.style as ContestStyle,
      frozen,
      problems: board.problems.map(({ problemIds, tag, attempts, accepted }) => ({
        // Where the column's header leads: the viewer's own variant, else the first.
        problemId: (canManage ? null : variantOf(problemIds, viewerHost)) ?? problemIds[0] ?? 0,
        problemIds,
        tag,
        attempts,
        accepted,
      })),
      rows: board.rows.map(({ counted: _, state, ...row }) => ({ ...row, state: state as TeamState })),
    };
  }
}
