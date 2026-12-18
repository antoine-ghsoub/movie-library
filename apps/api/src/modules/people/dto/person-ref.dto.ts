import { ApiProperty } from '@nestjs/swagger';

/**
 * A person as embedded in a movie (director or cast member).
 * In its own file because movie.dto.ts imports it and person.dto.ts imports movie.dto.ts:
 * keeping it here avoids a circular import between the two.
 */
export class PersonRefDto {
  @ApiProperty({ example: 31 })
  id!: number;

  @ApiProperty({ example: 'Denis Villeneuve' })
  name!: string;
}
