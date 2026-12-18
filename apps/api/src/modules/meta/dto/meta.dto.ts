import { ApiProperty } from '@nestjs/swagger';
import { ROLES, type Role } from '../../../common/domain.js';
import type { PosterMode } from '../../../config/app-config.js';

/** A demo login the SPA may show as a one-click button. */
export class DemoAccountDto {
  @ApiProperty({ enum: ROLES, enumName: 'Role', example: 'member' })
  role!: Role;

  @ApiProperty({ example: 'member@demo.local' })
  email!: string;

  @ApiProperty({ description: 'Public demo password.', example: 'demo-member-password' })
  password!: string;
}

/** Public facts about this server, fetched once by the SPA at start. */
export class MetaDto {
  @ApiProperty({
    type: () => DemoAccountDto,
    isArray: true,
    description:
      'Only accounts whose password is public on this server (never the admin, ' +
      'unless the server deliberately publishes it).',
  })
  demoAccounts!: DemoAccountDto[];

  @ApiProperty({ description: 'Whether "Ask AI" is offered.', example: true })
  aiEnabled!: boolean;

  @ApiProperty({ description: 'Whether new accounts can be created.', example: true })
  registrationEnabled!: boolean;

  @ApiProperty({
    enum: ['remote', 'generated'],
    enumName: 'PosterMode',
    description: '`generated`: the server sends no poster URLs and the SPA draws every poster.',
    example: 'remote',
  })
  posters!: PosterMode;

  @ApiProperty({ example: '1.0.0' })
  version!: string;

  @ApiProperty({ example: 'unknown' })
  gitSha!: string;
}
