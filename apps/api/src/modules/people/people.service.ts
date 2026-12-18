import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { CreditRole } from '../../common/domain.js';
import { MovieReadService } from '../movies/movie-read.service.js';
import type { PersonDetailDto, PersonListDto, PersonQueryDto } from './dto/person.dto.js';
import { PeopleRepository } from './people.repository.js';

@Injectable()
export class PeopleService {
  constructor(
    private readonly repository: PeopleRepository,
    private readonly movies: MovieReadService,
  ) {}

  /** The people picker: name matches for a text, or the most credited people without one. */
  search(query: PersonQueryDto): PersonListDto {
    const items =
      query.q === undefined
        ? this.repository.mostCredited(query.limit)
        : this.repository.searchByName(query.q, query.limit);
    return { items };
  }

  /** A person and their movies (deleted ones left out), newest first, split by role. */
  detail(id: number, viewer: AuthUser | null): PersonDetailDto {
    const person = this.repository.findById(id);
    if (!person) {
      throw new NotFoundException('Person not found');
    }
    const credits = this.repository.creditsOf(id);
    // One batch of cards for both roles; a movie the person directed and acted in appears twice.
    const movieIds = [...new Set(credits.map((credit) => credit.movieId))];
    const cards = new Map(
      this.movies.summariesByIds(movieIds, viewer).map((card) => [card.id, card]),
    );
    const cardsFor = (role: CreditRole) =>
      credits
        .filter((credit) => credit.role === role)
        .flatMap((credit) => cards.get(credit.movieId) ?? []);

    return { ...person, directed: cardsFor('director'), actedIn: cardsFor('cast') };
  }
}
