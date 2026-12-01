import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { SiteSettingsRepository } from './site.repository.js';

const os = implement(contract.site);

/** Site-wide settings. Public: the web server reads them for every page. */
@Controller()
export class SiteController {
  constructor(private readonly settings: SiteSettingsRepository) {}

  @Implement(contract.site)
  routes() {
    return {
      settings: os.settings.handler(() => this.settings.get()),
    };
  }
}
