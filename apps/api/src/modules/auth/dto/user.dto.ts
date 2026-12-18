import { ApiProperty } from '@nestjs/swagger';
import { ROLES, type Role } from '../../../common/domain.js';

/** The signed-in user, as the front end sees it. */
export class UserDto {
  @ApiProperty({ example: 7 })
  id!: number;

  @ApiProperty({ example: 'member@demo.local' })
  email!: string;

  @ApiProperty({ example: 'Demo Member' })
  displayName!: string;

  @ApiProperty({ enum: ROLES, enumName: 'Role', example: 'member' })
  role!: Role;

  @ApiProperty({
    description: 'Shared demo account: password changes and some admin actions are refused.',
    example: false,
  })
  isDemo!: boolean;
}
