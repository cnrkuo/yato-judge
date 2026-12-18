import { UserLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { fake } from '../../testing/fixtures.js';
import type { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { IpGate } from './ip-gate.js';

const student = { level: UserLevel.USER, allowedNetworks: ['192.168.222.27/32'] };
const teacher = { level: UserLevel.ADMIN, allowedNetworks: ['192.168.222.2/32'] };

/** A gate over a switch that is `on`, counting how often it is read. */
function gate(on: boolean) {
  const reads = { count: 0 };
  const settings = fake<SiteSettingsRepository>({
    get: async () => {
      reads.count++;
      return { ipRestriction: on, introductions: {} };
    },
  });
  return { gate: new IpGate(settings), reads };
}

describe('IpGate', () => {
  it('lets everyone through while the switch is off', async () => {
    expect(await gate(false).gate.check(student, '203.0.113.9')).toBe(true);
  });

  it('keeps a restricted account on its own machine while the switch is on, mapped addresses included', async () => {
    const { gate: ip } = gate(true);
    expect(await ip.check(student, '203.0.113.9')).toBe(false);
    expect(await ip.check(student, '192.168.222.28')).toBe(false);
    expect(await ip.check(student, '::ffff:192.168.222.27')).toBe(true);
  });

  it('never holds back administrators, nor accounts without allowed addresses, and does not read the switch for them', async () => {
    const { gate: ip, reads } = gate(true);
    expect(await ip.check(teacher, '203.0.113.9')).toBe(true);
    expect(await ip.check({ level: UserLevel.USER, allowedNetworks: [] }, '203.0.113.9')).toBe(true);
    expect(reads.count).toBe(0);
  });

  it('reads the switch at most every 5 seconds, unless told to forget it', async () => {
    const { gate: ip, reads } = gate(true);
    await ip.check(student, '192.168.222.27', 0);
    await ip.check(student, '192.168.222.27', 4_999);
    expect(reads.count).toBe(1);
    await ip.check(student, '192.168.222.27', 5_000);
    expect(reads.count).toBe(2);
    ip.forget();
    await ip.check(student, '192.168.222.27', 5_001);
    expect(reads.count).toBe(3);
  });
});
