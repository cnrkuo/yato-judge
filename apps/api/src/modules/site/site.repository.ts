import { Inject, Injectable } from '@nestjs/common';
import { Locale, type SiteSettings } from '@yato/contract';
import { eq } from 'drizzle-orm';
import { type Database, DB } from '../../database/database.module.js';
import { siteSettings } from '../../database/schema.js';

/** What applies until an administrator saves the settings for the first time. */
export const DEFAULT_SITE_SETTINGS: SiteSettings = { locale: Locale.EN };

const LOCALES: readonly string[] = Object.values(Locale);

@Injectable()
export class SiteSettingsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async get(): Promise<SiteSettings> {
    const [row] = await this.db.select().from(siteSettings).where(eq(siteSettings.id, 1));
    if (!row) return DEFAULT_SITE_SETTINGS;
    // A locale the interface no longer has falls back to the default.
    return { locale: LOCALES.includes(row.locale) ? (row.locale as Locale) : DEFAULT_SITE_SETTINGS.locale };
  }

  async save(settings: SiteSettings): Promise<void> {
    await this.db
      .insert(siteSettings)
      .values({ id: 1, ...settings })
      .onConflictDoUpdate({ target: siteSettings.id, set: { ...settings, updatedAt: new Date() } });
  }
}
