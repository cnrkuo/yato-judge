import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../testing/database.js';
import { SiteSettingsRepository } from './site-settings.repository.js';

const db = useTestDatabase();
const repository = () => new SiteSettingsRepository(db());

describe('SiteSettingsRepository.ipRestriction', () => {
  it('is off until an administrator saves the settings', async () => {
    expect(await repository().ipRestriction()).toBe(false);
  });

  it('reads back the latest setting', async () => {
    await repository().setIpRestriction(true);
    await repository().setIpRestriction(false);
    await repository().setIpRestriction(true);
    expect(await repository().ipRestriction()).toBe(true);
  });
});
