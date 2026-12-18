import { z } from 'zod';

/**
 * Limits of the API's auth DTOs (apps/api/src/modules/auth/dto/auth.dto.ts), so the forms refuse
 * what the server would refuse before anything is sent.
 */

/** RegisterDto.email and LoginDto.email: @MaxLength(254). */
export const MAX_EMAIL_LENGTH = 254;
/** RegisterDto.displayName: @Trim() then @Length(1, 50). */
export const MAX_DISPLAY_NAME_LENGTH = 50;
/** MIN_PASSWORD_LENGTH: RegisterDto.password and ChangePasswordDto.newPassword. */
export const MIN_PASSWORD_LENGTH = 10;
/** MAX_PASSWORD_LENGTH: every password field, LoginDto and ChangePasswordDto.currentPassword too. */
export const MAX_PASSWORD_LENGTH = 128;

/** The server trims and lower-cases e-mail addresses (@NormaliseEmail), so trim here as well. */
export const emailField = z
  .string()
  .trim()
  .min(1, 'Enter your e-mail address.')
  .max(MAX_EMAIL_LENGTH, `An e-mail address has at most ${MAX_EMAIL_LENGTH} characters.`)
  .pipe(z.email('Enter an e-mail address like name@example.com.'));

/** A password the user already has (sign-in, current password): only the length cap applies. */
export function existingPasswordField(emptyMessage: string) {
  return z
    .string()
    .min(1, emptyMessage)
    .max(MAX_PASSWORD_LENGTH, `Passwords have at most ${MAX_PASSWORD_LENGTH} characters.`);
}

/** A password being chosen (sign-up, password change). Not trimmed: spaces count. */
export const newPasswordField = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
  .max(MAX_PASSWORD_LENGTH, `Use at most ${MAX_PASSWORD_LENGTH} characters.`);

/** The rules for a new password, shown next to the field before anyone types. */
export const NEW_PASSWORD_RULES = `${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters. Spaces are allowed, so a few unrelated words work well.`;
