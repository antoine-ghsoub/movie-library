import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Public, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { SessionCookie } from '../../common/auth/session-cookie.js';
import { SessionService } from '../../common/auth/session.service.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import {
  THROTTLE_PASSWORD_CHANGE,
  THROTTLE_REGISTER,
  ThrottleLogin,
} from '../../common/security/throttle.js';
import { AuthService } from './auth.service.js';
import {
  AuthResponseDto,
  ChangePasswordDto,
  LoginDto,
  MeResponseDto,
  RegisterDto,
} from './dto/auth.dto.js';
import { toUserDto } from './dto/user.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly cookie: SessionCookie,
  ) {}

  @Post('register')
  @Public()
  @Throttle(THROTTLE_REGISTER)
  @ApiOperation({
    summary: 'Create a member account and sign in',
    description: 'Sets the session cookie. 403 when registration is closed or the user cap is hit.',
  })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiProblems(400, 403, 409, 429, 503)
  async register(
    @Body() body: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    const { user, token } = await this.auth.register(body, this.cookie.read(request));
    this.cookie.set(response, token);
    return { user: toUserDto(user) };
  }

  @Post('login')
  @Public()
  @ThrottleLogin()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in with e-mail and password',
    description: 'Sets the session cookie. Wrong credentials and disabled accounts are both 401.',
  })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiProblems(400, 401, 403, 429, 503)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponseDto> {
    const { user, token } = await this.auth.login(body, this.cookie.read(request));
    this.cookie.set(response, token);
    return { user: toUserDto(user) };
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Sign out',
    description: 'Ends the current session and clears the cookie. 204 even without a session.',
  })
  @ApiNoContentResponse({ description: 'Signed out.' })
  @ApiProblems(403)
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): void {
    const token = this.cookie.read(request);
    if (token) {
      this.sessions.revoke(token);
    }
    this.cookie.clear(response);
  }

  @Get('me')
  @Public()
  @ApiOperation({
    summary: 'The signed-in user',
    description: 'Always 200; `user` is null when not signed in.',
  })
  @ApiOkResponse({ type: MeResponseDto })
  getCurrentUser(@CurrentUser() user: AuthUser | null): MeResponseDto {
    return { user: user ? toUserDto(user) : null };
  }

  @Patch('password')
  @Roles('member')
  @Throttle(THROTTLE_PASSWORD_CHANGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Change my password',
    description:
      'A wrong current password is a 400 on `currentPassword`. Other sessions are ended. ' +
      'Refused (403) for demo accounts.',
  })
  @ApiNoContentResponse({ description: 'Password changed.' })
  @ApiProblems(400, 429, 503)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: ChangePasswordDto,
    @Req() request: Request,
  ): Promise<void> {
    return this.auth.changePassword(user, body, this.cookie.read(request));
  }
}
