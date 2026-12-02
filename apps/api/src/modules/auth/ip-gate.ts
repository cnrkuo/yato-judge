import { Injectable } from '@nestjs/common';
import { networkContains, parseNetwork, UserLevel } from '@yato/contract';
import { SiteSettingsRepository } from '../admin/site-settings.repository.js';

/** The switch is read from the database at most this often. */
const SWITCH_CACHE_MS = 5_000;

/**
 * The site's IP restriction. While administrators have it switched on, an
 * account with allowed addresses (a student's lab machine) counts only from
 * them: elsewhere it cannot log in, and a session opened there is treated as
 * logged out. Accounts without allowed addresses, and administrators, are
 * never held back.
 */
@Injectable()
export class IpGate {
  private switched: { at: number; on: boolean } | undefined;

  constructor(private readonly settings: SiteSettingsRepository) {}

  /** Whether `user` may be served at `address` now. */
  async check(
    user: { level: number; allowedNetworks: readonly string[] },
    address: string,
    now = Date.now(),
  ): Promise<boolean> {
    if (user.level >= UserLevel.ADMIN || user.allowedNetworks.length === 0) return true;
    if (!(await this.switchedOn(now))) return true;
    return user.allowedNetworks.some((text) => {
      const network = parseNetwork(text);
      return network !== null && networkContains(network, address);
    });
  }

  /** After an administrator flipped the switch: the next check reads it again. */
  forget(): void {
    this.switched = undefined;
  }

  private async switchedOn(now: number): Promise<boolean> {
    if (!this.switched || now - this.switched.at >= SWITCH_CACHE_MS) {
      this.switched = { at: now, on: await this.settings.ipRestriction() };
    }
    return this.switched.on;
  }
}
