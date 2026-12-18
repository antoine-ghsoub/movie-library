import { Module } from '@nestjs/common';
import { GenresController } from './genres.controller.js';
import { GenresRepository } from './genres.repository.js';

@Module({
  controllers: [GenresController],
  providers: [GenresRepository],
})
export class GenresModule {}
