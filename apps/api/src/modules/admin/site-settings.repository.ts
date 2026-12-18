import { Inject, Injectable } from '@nestjs/common';
import type { SiteSettings } from '@yato/contract';
import { type Database, DB } from '../../database/database.module.js';
import { siteSettings } from '../../database/schema.js';

/** The single row of site-wide settings; defaults until an administrator saves one. */
@Injectable()
export class SiteSettingsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async get(): Promise<SiteSettings> {
    const [row] = await this.db
      .select({ ipRestriction: siteSettings.ipRestriction, introductions: siteSettings.introductions })
      .from(siteSettings)
      .limit(1);
    return row ?? { ipRestriction: false, introductions: {} };
  }

  async update(patch: Partial<SiteSettings>): Promise<void> {
    if (Object.keys(patch).length === 0) return;
    await this.db
      .insert(siteSettings)
      .values({ id: 1, ...patch })
      .onConflictDoUpdate({ target: siteSettings.id, set: patch });
  }
}
