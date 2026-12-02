import { Inject, Injectable } from '@nestjs/common';
import { type Database, DB } from '../../database/database.module.js';
import { siteSettings } from '../../database/schema.js';

/** The single row of site-wide settings; defaults until an administrator saves one. */
@Injectable()
export class SiteSettingsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async ipRestriction(): Promise<boolean> {
    const [row] = await this.db.select({ on: siteSettings.ipRestriction }).from(siteSettings).limit(1);
    return row?.on ?? false;
  }

  async setIpRestriction(on: boolean): Promise<void> {
    await this.db
      .insert(siteSettings)
      .values({ id: 1, ipRestriction: on })
      .onConflictDoUpdate({ target: siteSettings.id, set: { ipRestriction: on } });
  }
}
