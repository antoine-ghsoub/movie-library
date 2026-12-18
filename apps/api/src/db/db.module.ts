import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service.js';

/** Makes DatabaseService injectable everywhere. Repositories inject it by class. */
@Global()
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DbModule {}
