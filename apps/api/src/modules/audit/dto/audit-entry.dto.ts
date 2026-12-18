import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Length, Matches, Min } from 'class-validator';
import { PageOf, PageQueryDto } from '../../../common/pagination/page.js';

export class AuditActorDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Admin' })
  displayName!: string;
}

/** One entry of the audit log. */
export class AuditEntryDto {
  @ApiProperty({ example: 512 })
  id!: number;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({
    type: () => AuditActorDto,
    nullable: true,
    description: 'Null for system actions.',
  })
  actor!: AuditActorDto | null;

  @ApiProperty({ example: 'movie.update' })
  action!: string;

  @ApiProperty({ example: 'movie' })
  entityType!: string;

  @ApiProperty({ type: Number, nullable: true, example: 42 })
  entityId!: number | null;

  @ApiProperty({
    type: 'object',
    nullable: true,
    description: 'Changed fields: `{ "title": { "from": "Alien", "to": "Aliens" } }`.',
    additionalProperties: {
      type: 'object',
      properties: { from: {}, to: {} },
      required: ['from', 'to'],
    },
    example: { title: { from: 'Alien', to: 'Aliens' } },
  })
  diff!: Record<string, { from: unknown; to: unknown }> | null;

  @ApiProperty({ type: String, nullable: true, example: '0b7c3c1e-6a43-4d47-9c39-2c6f1d1f8a52' })
  requestId!: string | null;
}

export class AuditEntryPage extends PageOf(AuditEntryDto) {}

/** Entries are listed newest first. */
export class AuditQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Exact action.', example: 'movie.update' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  @Matches(/^[a-z_.]+$/)
  action?: string;

  @ApiPropertyOptional({ description: 'Exact entity type.', example: 'movie' })
  @IsOptional()
  @IsString()
  @Length(1, 30)
  @Matches(/^[a-z_]+$/)
  entityType?: string;

  @ApiPropertyOptional({ description: 'Actor user id.', minimum: 1, example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  actor?: number;
}
