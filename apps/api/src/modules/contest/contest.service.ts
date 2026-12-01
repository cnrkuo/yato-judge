import { Injectable } from '@nestjs/common';
import {
  ContestPhase,
  ContestProblemState,
  type ContestStyle,
  LANGUAGES,
  type Language,
  PARTICIPATING_STATES,
  parseNetwork,
  RegisterType,
  TeamState,
} from '@yato/contract';
import { type Actor, isAdmin, requireAdmin, requireUser } from '../../common/actor.js';
import { hasDuplicates } from '../../common/collections.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { type PageInput, pageOf } from '../../common/pagination.js';
import { resolveWindow, type TimeWindow } from '../../common/time-window.js';
import { config } from '../../config.js';
import { ProblemRepository } from '../problem/problem.repository.js';
import { SubmissionRepository } from '../submission/submission.repository.js';
import { UserRepository } from '../user/user.repository.js';
import { type ContestProblemInput, ContestRepository, type ContestRow } from './contest.repository.js';
import { LabRepository } from './lab.repository.js';
import { buildScoreboard } from './scoreboard.js';
import { repeatedTagWithoutLab, slotsOf, variantOf } from './variants.js';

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
  /** Languages participants may submit in; empty for any. */
  languages: Language[];
  /** Seconds between a participant's submissions while it runs; null for the site's default. */
  submitCooldownSec: number | null;
  /** Where participants may use their accounts while it runs; empty for anywhere. */
  labNetworks: string[];
  problems: ContestProblemInput[];
}

const isParticipating = (state: number) => PARTICIPATING_STATES.includes(state as TeamState);

/** Allowed languages as stored: once each, in menu order. */
const normalizeLanguages = (languages: readonly Language[]): Language[] =>
  LANGUAGES.filter((language) => languages.includes(language));

/** Lab networks as stored: normal form (`10.1.5.0/24`), once each, in the order given. */
const normalizeLabNetworks = (networks: readonly string[]): string[] => [
  ...new Set(networks.flatMap((text) => parseNetwork(text)?.cidr ?? [])),
];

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
    private readonly lab: LabRepository,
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
      languages: contest.languages as Language[],
      submitCooldownSec: contest.submitCooldownSec ?? config.submitIntervalSec,
      lab: contest.labNetworks.length > 0,
      myState,
      canManage,
      canEnter,
      problems: canEnter ? this.problemsFor(problemRows, canManage, registration?.host ?? null) : [],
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
      languages: contest.languages as Language[],
      submitCooldownSec: contest.submitCooldownSec,
      labNetworks: contest.labNetworks,
      problems: problems.map(({ problemId, tag, state }) => ({ problemId, tag, state: state as ContestProblemState })),
    };
  }

  async create(actor: Actor, input: ContestInput): Promise<{ id: number }> {
    requireAdmin(actor);
    const { problems, startAt, endAt, languages, labNetworks, ...fields } = input;
    const { window } = resolveWindow({ startAt, endAt });
    checkWindow(window);
    const lab = normalizeLabNetworks(labNetworks);
    await this.checkProblems(problems, lab);
    const id = await this.contests.create(
      { ...fields, ...window, languages: normalizeLanguages(languages), labNetworks: lab, ownerId: actor.id },
      problems,
    );
    return { id };
  }

  async update(actor: Actor, id: number, input: Partial<ContestInput>): Promise<void> {
    requireAdmin(actor);
    const { contest } = await this.load(id);
    const { problems, startAt, endAt, languages, labNetworks, ...fields } = input;
    const { patch, window } = resolveWindow({ startAt, endAt }, contest);
    checkWindow(window);
    const lab = labNetworks && normalizeLabNetworks(labNetworks);
    if (problems) await this.checkProblems(problems, lab ?? contest.labNetworks);
    // Without lab networks, problems that already share a tag would have no host numbers.
    else if (lab) this.checkVariants(await this.contests.listProblems(id), lab);
    await this.contests.update(
      id,
      {
        ...fields,
        ...patch,
        ...(languages && { languages: normalizeLanguages(languages) }),
        ...(lab && { labNetworks: lab }),
      },
      problems,
    );
  }

  private async checkProblems(problems: ContestProblemInput[], labNetworks: readonly string[]): Promise<void> {
    if (hasDuplicates(problems.map((p) => p.problemId))) {
      throw new BadRequestError('A problem can only appear once in a contest');
    }
    this.checkVariants(problems, labNetworks);
    const [missing] = await this.problems.missingIds(problems.map((p) => p.problemId));
    if (missing !== undefined) throw new BadRequestError(`Problem ${missing} does not exist`);
  }

  /** A tag on several problems makes variants, which lab networks hand out by host number. */
  private checkVariants(problems: readonly { tag: string }[], labNetworks: readonly string[]): void {
    const tag = repeatedTagWithoutLab(problems, labNetworks);
    if (tag !== null) {
      throw new BadRequestError(
        `Several problems share tag ${tag}. Lab addresses decide who gets which; add them, or give each problem its own tag.`,
      );
    }
  }

  async register(actor: Actor, id: number, password?: string): Promise<{ state: TeamState }> {
    requireUser(actor);
    const { contest } = await this.load(id);
    if ((await this.contests.stateOf(id, actor.id)) !== undefined) {
      throw new ConflictError('You have already registered for this contest');
    }
    if (phaseOf(contest, new Date()) === ContestPhase.ENDED) throw new ForbiddenError('This contest has ended');

    let state: TeamState;
    switch (contest.registerType) {
      case RegisterType.OPEN:
        state = TeamState.ACCEPTED;
        break;
      case RegisterType.PERMIT_REQUIRED:
        state = TeamState.PENDING;
        break;
      case RegisterType.PASSWORD:
        if (password !== contest.registerPassword) throw new ForbiddenError('Wrong contest password');
        state = TeamState.ACCEPTED;
        break;
      default:
        throw new ForbiddenError('Registration is not open for this contest');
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
      host: row.host,
    }));
  }

  /**
   * Approves, rejects, hides or adds a participant. `host` changes their host
   * number, and so their variants; `null` clears it, and their next request
   * from the lab numbers them afresh.
   */
  async setParticipant(
    actor: Actor,
    id: number,
    userId: number,
    state: TeamState,
    note?: string,
    host?: number | null,
  ): Promise<void> {
    requireAdmin(actor);
    await this.load(id);
    if (state === TeamState.NOT_REGISTERED) throw new BadRequestError('Invalid participant state');
    if (!(await this.users.findById(userId))) throw new NotFoundError('User');
    await this.contests.setParticipant(id, userId, state, note, host);
  }

  /** The seat map's data: each participant's seat and where every account was seen in the lab. */
  async seats(actor: Actor, id: number) {
    requireAdmin(actor);
    const now = new Date();
    const { contest } = await this.load(id);
    const [participantRows, sightingRows] = await Promise.all([
      this.contests.listParticipants(id),
      this.lab.sightings(id),
    ]);
    const sightingsOf = (userId: number) =>
      sightingRows
        .filter((row) => row.userId === userId)
        .map((row) => ({
          address: row.address,
          firstSeenAt: row.firstSeenAt.toISOString(),
          lastSeenAt: row.lastSeenAt.toISOString(),
        }));
    const registered = new Set(participantRows.map((row) => row.userId));
    const others = new Map<number, { id: number; username: string; nickname: string | null }>();
    for (const row of sightingRows) {
      if (!registered.has(row.userId))
        others.set(row.userId, { id: row.userId, username: row.username, nickname: row.nickname });
    }
    return {
      labNetworks: contest.labNetworks,
      running: phaseOf(contest, now) === ContestPhase.RUNNING,
      now: now.toISOString(),
      participants: participantRows.map((row) => ({
        user: { id: row.userId, username: row.username },
        nickname: row.nickname,
        state: row.state as TeamState,
        host: row.host,
        sightings: sightingsOf(row.userId),
      })),
      others: [...others.values()].map(({ id: userId, username, nickname }) => ({
        user: { id: userId, username },
        nickname,
        sightings: sightingsOf(userId),
      })),
    };
  }

  /**
   * Scoreboard rules, as in the legacy system:
   * - Public (guests included) from the moment the contest starts.
   * - Everyone except managers sees the frozen board: only submissions made
   *   before the last `freezeSec` seconds count. It stays frozen after the
   *   contest ends, so results can be revealed at a ceremony; publish the
   *   final standings by setting the freeze to 0.
   * - Managers always see everything.
   * - HIDDEN teams appear only to managers and to themselves.
   * - Only submissions in the contest's allowed languages count. They are
   *   refused at submission time already; this also covers ones made before
   *   their author registered, or before the allowed languages changed.
   */
  async scoreboard(actor: Actor, id: number) {
    const now = new Date();
    const { contest } = await this.load(id);
    const canManage = isAdmin(actor);
    if (!canManage && phaseOf(contest, now) === ContestPhase.PREPARING) {
      throw new ForbiddenError('The scoreboard opens when the contest starts');
    }

    const freezeAt = new Date(Math.max(contest.startAt.getTime(), contest.endAt.getTime() - contest.freezeSec * 1000));
    const frozen = !canManage && contest.freezeSec > 0 && now >= freezeAt;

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
      .map((p) => ({ id: p.userId, username: p.username, state: p.state, host: p.host }));
    const submissions = await this.submissions.forScoreboard(
      problems.filter((p) => !p.hidden).map((p) => p.problemId),
      users.map((u) => u.id),
      contest.startAt,
      frozen ? freezeAt : contest.endAt,
      contest.languages,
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
