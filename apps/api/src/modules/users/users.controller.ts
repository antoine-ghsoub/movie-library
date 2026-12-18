import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ParseIdPipe } from '../../common/http/parse-id.pipe.js';
import { RequestId } from '../../common/http/request-id.js';
import {
  AdminUserDto,
  AdminUserPage,
  AdminUserQueryDto,
  UpdateUserDto,
} from './dto/admin-user.dto.js';
import type { UserOverview } from './users.repository.js';
import { UsersService } from './users.service.js';

/** Explicit field list: whatever the repository returns, nothing else reaches the client. */
function toAdminUserDto(user: UserOverview): AdminUserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    isDemo: user.isDemo,
    disabledAt: user.disabledAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
  };
}

/** User management for admins. */
@ApiTags('admin')
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Roles('admin')
  @ApiOperation({ summary: 'List users, newest first' })
  @ApiOkResponse({ type: AdminUserPage })
  @ApiProblems(400)
  listUsers(@Query() query: AdminUserQueryDto): AdminUserPage {
    const page = this.users.list(query);
    return { ...page, items: page.items.map(toAdminUserDto) };
  }

  @Patch(':id')
  @Roles('admin')
  @ApiOperation({
    summary: 'Change a user’s role or disable the account (audited)',
    description: 'Refused (403) for yourself, demo accounts, or the last enabled admin.',
  })
  @ApiOkResponse({ type: AdminUserDto })
  @ApiProblems(400, 404)
  updateUser(
    @Param('id', ParseIdPipe) id: number,
    @Body() body: UpdateUserDto,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): AdminUserDto {
    return toAdminUserDto(this.users.update(user, id, body, requestId));
  }

  @Delete(':id/sessions')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign a user out everywhere (audited)' })
  @ApiNoContentResponse({ description: 'All sessions of the user ended.' })
  @ApiProblems(400, 404)
  revokeUserSessions(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): void {
    this.users.revokeSessions(user, id, requestId);
  }
}
