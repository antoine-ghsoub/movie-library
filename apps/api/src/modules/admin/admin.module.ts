import { Module } from '@nestjs/common';
import { SeedModule } from '../../seed/seed.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SearchModule } from '../search/search.module.js';
import { AdminController } from './admin.controller.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
import { RuntimeService } from './runtime.service.js';

@Module({
  imports: [AuditModule, SeedModule, SearchModule],
  controllers: [AdminController],
  providers: [AdminService, AdminRepository, RuntimeService],
})
export class AdminModule {}
