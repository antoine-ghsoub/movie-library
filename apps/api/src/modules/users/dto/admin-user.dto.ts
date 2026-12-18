import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { ROLES, type Role } from '../../../common/domain.js';
import { PageOf, PageQueryDto } from '../../../common/pagination/page.js';
import { Trim } from '../../../common/validation/decorators.js';
import { UserDto } from '../../auth/dto/user.dto.js';

/** A user as the admin screen shows it. */
export class AdminUserDto extends UserDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Set when the account is disabled (it cannot sign in).',
    example: null,
  })
  disabledAt!: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Latest activity over all sessions (5-minute resolution); null if never.',
    example: null,
  })
  lastSeenAt!: string | null;
}

export class AdminUserPage extends PageOf(AdminUserDto) {}

/** Users are listed newest first. */
export class AdminUserQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Substring of the e-mail address or display name.',
    maxLength: 100,
    example: 'demo',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ enum: ROLES, enumName: 'Role' })
  @IsOptional()
  @IsIn(ROLES)
  role?: Role;
}

/**
 * Body of `PATCH /admin/users/:id`. Refused (403) for the caller's own account, for demo accounts
 * and when it would leave no enabled admin. Disabling a user also ends their sessions.
 */
export class UpdateUserDto {
  @ApiPropertyOptional({ enum: ROLES, enumName: 'Role', example: 'editor' })
  @IsOptional()
  @IsIn(ROLES)
  role?: Role;

  @ApiPropertyOptional({ description: 'true disables the account, false enables it.' })
  @IsOptional()
  @IsBoolean()
  disabled?: boolean;
}
