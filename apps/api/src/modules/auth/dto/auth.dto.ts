import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { CodePointLength, NormaliseEmail, Trim } from '../../../common/validation/decorators.js';
import { UserDto } from './user.dto.js';

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export class RegisterDto {
  @ApiProperty({ description: 'Stored lower-cased.', maxLength: 254, example: 'ada@example.com' })
  @NormaliseEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 1, maxLength: 50, example: 'Ada' })
  @Trim()
  @IsString()
  @CodePointLength(1, 50)
  displayName!: string;

  @ApiProperty({
    minLength: MIN_PASSWORD_LENGTH,
    maxLength: MAX_PASSWORD_LENGTH,
    example: 'correct horse battery',
  })
  @IsString()
  @Length(MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH)
  password!: string;
}

export class LoginDto {
  @ApiProperty({ maxLength: 254, example: 'member@demo.local' })
  @NormaliseEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 1, maxLength: MAX_PASSWORD_LENGTH, example: 'correct horse battery' })
  @IsString()
  @Length(1, MAX_PASSWORD_LENGTH)
  password!: string;
}

export class ChangePasswordDto {
  @ApiProperty({ minLength: 1, maxLength: MAX_PASSWORD_LENGTH })
  @IsString()
  @Length(1, MAX_PASSWORD_LENGTH)
  currentPassword!: string;

  @ApiProperty({ minLength: MIN_PASSWORD_LENGTH, maxLength: MAX_PASSWORD_LENGTH })
  @IsString()
  @Length(MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH)
  newPassword!: string;
}

/** Returned by register and login, together with the session cookie. */
export class AuthResponseDto {
  @ApiProperty({ type: () => UserDto })
  user!: UserDto;
}

/** `GET /auth/me`: 200 for everyone, with `user: null` when not signed in. */
export class MeResponseDto {
  @ApiProperty({ type: () => UserDto, nullable: true })
  user!: UserDto | null;
}
