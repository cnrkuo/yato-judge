import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../testing/database.js';
import { SiteSettingsRepository } from './site-settings.repository.js';

const db = useTestDatabase();
const repository = () => new SiteSettingsRepository(db());

describe('SiteSettingsRepository', () => {
  it('defaults to no IP restriction and no introductions until settings are saved', async () => {
    expect(await repository().get()).toEqual({ ipRestriction: false, introductions: {} });
  });

  it('reads back persisted introductions', async () => {
    const introductions = { en: 'Welcome', 'zh-TW': '歡迎' };
    await repository().update({ introductions });
    expect(await repository().get()).toEqual({ ipRestriction: false, introductions });
  });

  it('preserves introductions when only the IP restriction changes', async () => {
    const introductions = { en: 'Welcome' };
    await repository().update({ introductions });
    await repository().update({ ipRestriction: true });
    expect(await repository().get()).toEqual({ ipRestriction: true, introductions });
  });

  it('preserves the IP restriction when only introductions change', async () => {
    await repository().update({ ipRestriction: true });
    await repository().update({ introductions: { 'zh-TW': '歡迎' } });
    expect(await repository().get()).toEqual({ ipRestriction: true, introductions: { 'zh-TW': '歡迎' } });
  });
});
