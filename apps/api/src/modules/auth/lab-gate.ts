import { Injectable } from '@nestjs/common';
import { canonicalAddress, hostOffset, type Network, parseNetwork, TeamState, UserLevel } from '@yato/contract';
import { LabRepository } from '../contest/lab.repository.js';

/** Registrations held to the lab while the exam runs: everyone but the rejected and the disqualified. */
const RESTRICTED: readonly number[] = [TeamState.PENDING, TeamState.ACCEPTED, TeamState.HIDDEN, TeamState.UNOFFICIAL];
/** A sighting's `last_seen_at` is written at most this often per account and address. */
const SIGHTING_INTERVAL_MS = 30_000;
/** The running exams with lab networks are asked for at most this often. */
const CONTESTS_CACHE_MS = 5_000;

const networksOf = (texts: readonly string[]): Network[] => texts.flatMap((text) => parseNetwork(text) ?? []);
const containing = (networks: readonly Network[], address: string) =>
  networks.find((network) => hostOffset(network, address) !== null);

/**
 * Exams taken only from the computer lab. While a contest with lab networks
 * runs, its participants' sessions count only from those addresses: from
 * anywhere else they cannot log in and are treated as logged out. From the
 * lab, the first request gives a participant their host number (which picks
 * their problem variants), and every account seen there is recorded for the
 * seat map. Administrators are never held back, seated or recorded.
 */
@Injectable()
export class LabGate {
  /** When each (contest, user, address) sighting was last written. */
  private readonly written = new Map<string, number>();
  private contests: { at: number; rows: { contestId: number; networks: Network[] }[] } | undefined;

  constructor(private readonly lab: LabRepository) {}

  /** `blockedBy`: the title of a running exam whose lab the address is outside of, or null. */
  async check(
    user: { id: number; level: number },
    address: string,
    now = new Date(),
  ): Promise<{ blockedBy: string | null }> {
    if (user.level >= UserLevel.ADMIN) return { blockedBy: null };
    const registrations = (await this.lab.runningLabContests(user.id, now)).filter((r) => RESTRICTED.includes(r.state));
    const seats = registrations.map((registration) => ({
      registration,
      network: containing(networksOf(registration.labNetworks), address),
    }));
    const outside = seats.find((seat) => !seat.network);
    if (outside) return { blockedBy: outside.registration.title };

    for (const { registration, network } of seats) {
      const host = network && hostOffset(network, address);
      if (registration.host === null && host !== null && host !== undefined) {
        await this.lab.claimHost(registration.contestId, user.id, host);
      }
    }
    await this.recordSightings(user.id, address, now);
    return { blockedBy: null };
  }

  private async recordSightings(userId: number, address: string, now: Date): Promise<void> {
    const canonical = canonicalAddress(address);
    if (canonical === null) return;
    for (const contest of await this.runningContests(now)) {
      if (!containing(contest.networks, canonical)) continue;
      const key = `${contest.contestId} ${userId} ${canonical}`;
      const last = this.written.get(key);
      if (last !== undefined && now.getTime() - last < SIGHTING_INTERVAL_MS) continue;
      this.written.set(key, now.getTime());
      await this.lab.sighted(contest.contestId, userId, canonical, now);
    }
    this.forgetOld(now);
  }

  private async runningContests(now: Date) {
    if (!this.contests || now.getTime() - this.contests.at >= CONTESTS_CACHE_MS) {
      const rows = await this.lab.labContestsAt(now);
      this.contests = {
        at: now.getTime(),
        rows: rows.map((row) => ({ contestId: row.contestId, networks: networksOf(row.labNetworks) })),
      };
    }
    return this.contests.rows;
  }

  /** Throttle entries older than the interval no longer hold anything back. */
  private forgetOld(now: Date): void {
    if (this.written.size < 10_000) return;
    for (const [key, at] of this.written) {
      if (now.getTime() - at >= SIGHTING_INTERVAL_MS) this.written.delete(key);
    }
  }
}
