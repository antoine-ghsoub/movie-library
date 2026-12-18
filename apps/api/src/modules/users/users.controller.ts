/* eslint-disable @typescript-eslint/no-unused-vars -- contract stub: parameters are used once implemented */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotImplementedException,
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

/** User management for admins. */
@ApiTags('admin')
@Controller('admin/users')
export class UsersController {
  @Get()
  @Roles('admin')
  @ApiOperation({ summary: 'List users, newest first' })
  @ApiOkResponse({ type: AdminUserPage })
  @ApiProblems(400)
  listUsers(@Query() query: AdminUserQueryDto): AdminUserPage {
    throw new NotImplementedException();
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
    throw new NotImplementedException();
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
    throw new NotImplementedException();
  }
}
