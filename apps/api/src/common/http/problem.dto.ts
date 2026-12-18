import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ProblemFieldErrorDto {
  @ApiProperty({
    description: 'Dotted path of the invalid field: `title`, `directors.0.name`, `cursor`.',
    example: 'title',
  })
  path!: string;

  @ApiProperty({ example: 'title should not be empty' })
  message!: string;
}

/** RFC 9457 problem details, the body of every error response (`application/problem+json`). */
export class ProblemDto {
  @ApiProperty({
    description: 'Problem type URI. `about:blank` means "see the status code".',
    example: 'about:blank',
  })
  type!: string;

  @ApiProperty({ description: 'Short summary of the problem type.', example: 'Bad Request' })
  title!: string;

  @ApiProperty({ description: 'HTTP status code.', example: 400 })
  status!: number;

  @ApiPropertyOptional({
    description: 'Human-readable explanation of this occurrence.',
    example: 'The request is invalid.',
  })
  detail?: string;

  @ApiProperty({ description: 'Path of the request that failed.', example: '/api/v1/movies' })
  instance!: string;

  @ApiProperty({
    description: 'Request ID, also sent in the X-Request-Id header. Quote it in bug reports.',
    example: '0b7c3c1e-6a43-4d47-9c39-2c6f1d1f8a52',
  })
  requestId!: string;

  @ApiPropertyOptional({
    description: 'Field-level validation errors (400 only).',
    type: () => ProblemFieldErrorDto,
    isArray: true,
  })
  errors?: ProblemFieldErrorDto[];
}
