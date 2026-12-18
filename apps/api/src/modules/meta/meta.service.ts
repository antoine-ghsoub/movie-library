import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { DEMO_ADMIN_EMAIL, PUBLIC_DEMO_ACCOUNTS } from '../../seed/demo-accounts.js';
import type { DemoAccountDto, MetaDto } from './dto/meta.dto.js';

/** Builds GET /meta from the configuration alone (no database access). */
@Injectable()
export class MetaService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  getMeta(): MetaDto {
    const { config } = this;
    return {
      demoAccounts: this.demoAccounts(),
      // Outside production a local rule-based stand-in answers when no AI endpoint is set.
      aiEnabled: config.ai !== null || config.nodeEnv !== 'production',
      registrationEnabled: config.registrationEnabled,
      posters: config.posters,
      version: config.version,
      gitSha: config.gitSha,
    };
  }

  /**
   * The member and editor always. The admin only where its password is deliberately public
   * (ADMIN_PASSWORD_PUBLIC, set by the local compose file) and actually set.
   */
  private demoAccounts(): DemoAccountDto[] {
    const accounts: DemoAccountDto[] = PUBLIC_DEMO_ACCOUNTS.map(({ role, email, password }) => ({
      role,
      email,
      password,
    }));
    const { adminPassword, adminPasswordPublic } = this.config;
    if (adminPasswordPublic && adminPassword) {
      accounts.push({ role: 'admin', email: DEMO_ADMIN_EMAIL, password: adminPassword });
    }
    return accounts;
  }
}
