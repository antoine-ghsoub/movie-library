import { ApiProperty } from '@nestjs/swagger';

export class HealthResponse {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';

  @ApiProperty({ description: 'Application version (APP_VERSION).', example: '1.0.0' })
  version!: string;

  @ApiProperty({ description: 'Git commit the build came from (GIT_SHA).', example: 'unknown' })
  gitSha!: string;
}

export class ReadyResponse {
  @ApiProperty({ enum: ['ready'], example: 'ready' })
  status!: 'ready';
}
