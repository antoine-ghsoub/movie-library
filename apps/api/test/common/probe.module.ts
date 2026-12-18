// Test-only routes that exercise the global guards, pipes and filter without depending on any
// feature module. Loaded with `createTestApp({ imports: [ProbeModule] })`.
import { Body, Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsArray, IsOptional, IsString, Length, ValidateNested } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../src/common/auth/access.decorators.js';
import type { AuthUser } from '../../src/common/auth/auth-user.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { users } from '../../src/db/schema.js';

class ProbeItemDto {
  @IsString()
  name!: string;
}

class ProbeBodyDto {
  @IsString()
  @Length(1, 10)
  title!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProbeItemDto)
  items?: ProbeItemDto[];
}

@Controller('probe')
class ProbeController {
  constructor(private readonly database: DatabaseService) {}

  @Get('public')
  @Public()
  getPublic(@CurrentUser() user: AuthUser | null) {
    return { user };
  }

  /** No access decorator: SessionGuard must still require a session. */
  @Get('default')
  getDefault() {
    return { ok: true };
  }

  @Get('member')
  @Roles('member')
  getMember(@CurrentUser() user: AuthUser) {
    return { role: user.role };
  }

  @Get('editor')
  @Roles('editor')
  getEditor() {
    return { ok: true };
  }

  @Get('admin')
  @Roles('admin')
  getAdmin() {
    return { ok: true };
  }

  @Post('public')
  @Public()
  @HttpCode(200)
  postPublic() {
    return { ok: true };
  }

  @Post('member')
  @Roles('member')
  @HttpCode(200)
  postMember() {
    return { ok: true };
  }

  @Post('validate')
  @Public()
  @HttpCode(200)
  postValidate(@Body() body: ProbeBodyDto) {
    return body;
  }

  @Get('crash')
  @Public()
  getCrash(): never {
    throw new Error('secret internals at /data/app.db');
  }

  @Post('duplicate')
  @Public()
  postDuplicate() {
    const user = { email: 'twice@test.local', displayName: 'Twice', passwordHash: 'x' };
    this.database.db.insert(users).values(user).run();
    this.database.db.insert(users).values(user).run();
  }

  /** Input no DTO checked, refused by the users_display_name_length CHECK. */
  @Post('check-violation')
  @Public()
  postCheckViolation() {
    this.database.db
      .insert(users)
      .values({ email: 'blank@test.local', displayName: '', passwordHash: 'x' })
      .run();
  }

  @Get('throttled')
  @Public()
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  getThrottled() {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
export class ProbeModule {}
