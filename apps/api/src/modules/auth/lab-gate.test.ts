import { TeamState, UserLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { fake } from '../../testing/fixtures.js';
import type { LabRepository } from '../contest/lab.repository.js';
import { LabGate } from './lab-gate.js';

const student = { id: 7, level: UserLevel.USER };
const teacher = { id: 2, level: UserLevel.ADMIN };
const now = new Date('2026-06-01T09:00:00Z');
const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

interface Registration {
  contestId: number;
  title: string;
  labNetworks: string[];
  state: number;
  host: number | null;
}
const midterm = (overrides: Partial<Registration> = {}): Registration => ({
  contestId: 1,
  title: 'Midterm',
  labNetworks: ['10.1.5.0/24'],
  state: TeamState.ACCEPTED,
  host: null,
  ...overrides,
});

/** A gate over a fake repository that records what it is asked to write. */
function gate(registrations: Registration[], running = registrations) {
  const calls = { registrations: 0, claims: [] as unknown[][], sightings: [] as unknown[][] };
  const lab = fake<LabRepository>({
    runningLabContests: async () => {
      calls.registrations++;
      return registrations;
    },
    labContestsAt: async () => running.map(({ contestId, labNetworks }) => ({ contestId, labNetworks })),
    claimHost: async (...args: unknown[]) => void calls.claims.push(args),
    sighted: async (...args: unknown[]) => void calls.sightings.push(args),
  });
  return { gate: new LabGate(lab), calls };
}

describe('LabGate', () => {
  it('blocks a participant outside the lab during the exam, naming it, and writes nothing', async () => {
    const { gate: lab, calls } = gate([midterm()]);
    await expect(lab.check(student, '203.0.113.7', now)).resolves.toEqual({ blockedBy: 'Midterm' });
    expect(calls.claims).toEqual([]);
    expect(calls.sightings).toEqual([]);
  });

  it("admits a participant in the lab, records their seat's host number and the sighting", async () => {
    const { gate: lab, calls } = gate([midterm()]);
    await expect(lab.check(student, '::ffff:10.1.5.37', now)).resolves.toEqual({ blockedBy: null });
    expect(calls.claims).toEqual([[1, 7, 37]]);
    expect(calls.sightings).toEqual([[1, 7, '10.1.5.37', now]]);
  });

  it('keeps a host number once there is one', async () => {
    const { gate: lab, calls } = gate([midterm({ host: 27 })]);
    await lab.check(student, '10.1.5.31', now);
    expect(calls.claims).toEqual([]);
  });

  it('lets everyone through when no exam with lab addresses is running', async () => {
    const { gate: lab, calls } = gate([]);
    await expect(lab.check(student, '203.0.113.7', now)).resolves.toEqual({ blockedBy: null });
    expect(calls.claims).toEqual([]);
    expect(calls.sightings).toEqual([]);
  });

  it('never restricts, seats or records administrators, even registered ones', async () => {
    const { gate: lab, calls } = gate([midterm()]);
    await expect(lab.check(teacher, '203.0.113.7', now)).resolves.toEqual({ blockedBy: null });
    await expect(lab.check(teacher, '10.1.5.2', now)).resolves.toEqual({ blockedBy: null });
    expect(calls).toEqual({ registrations: 0, claims: [], sightings: [] });
  });

  it('does not restrict rejected or disqualified users, nor give them a seat', async () => {
    for (const state of [TeamState.REJECTED, TeamState.DROPPED]) {
      const { gate: lab, calls } = gate([midterm({ state })]);
      await expect(lab.check(student, '203.0.113.7', now)).resolves.toEqual({ blockedBy: null });
      await lab.check(student, '10.1.5.37', now);
      expect(calls.claims).toEqual([]);
    }
  });

  it('restricts pending, unofficial and hidden participants too', async () => {
    for (const state of [TeamState.PENDING, TeamState.UNOFFICIAL, TeamState.HIDDEN]) {
      const { gate: lab } = gate([midterm({ state })]);
      await expect(lab.check(student, '203.0.113.7', now)).resolves.toEqual({ blockedBy: 'Midterm' });
    }
  });

  it('needs the session inside the lab of every running exam the user is in', async () => {
    const other = midterm({ contestId: 2, title: 'Quiz', labNetworks: ['10.1.6.0/24'] });
    const { gate: lab } = gate([midterm(), other]);
    await expect(lab.check(student, '10.1.5.37', now)).resolves.toEqual({ blockedBy: 'Quiz' });
  });

  it('records accounts seen in the lab that are not in the exam', async () => {
    const { gate: lab, calls } = gate([], [midterm()]);
    await lab.check(student, '10.1.5.40', now);
    expect(calls.sightings).toEqual([[1, 7, '10.1.5.40', now]]);
  });

  it('writes a sighting at most every 30 seconds per account and address', async () => {
    const { gate: lab, calls } = gate([midterm({ host: 37 })]);
    await lab.check(student, '10.1.5.37', now);
    await lab.check(student, '10.1.5.37', later(10));
    await lab.check(student, '10.1.5.38', later(11));
    await lab.check(student, '10.1.5.37', later(31));
    expect(calls.sightings.map(([, , address, at]) => [address, at])).toEqual([
      ['10.1.5.37', now],
      ['10.1.5.38', later(11)],
      ['10.1.5.37', later(31)],
    ]);
  });
});
