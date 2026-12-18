import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MovieCard, posterTransitionName, type MovieCardData } from '@/features/catalog';
import { expectNoAxeViolations } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const movie: MovieCardData = {
  id: 42,
  title: 'Blade Runner',
  year: 1982,
  posterUrl: 'https://upload.wikimedia.org/wikipedia/en/blade-runner.png',
  genres: ['Science Fiction', 'Thriller', 'Drama'],
  ratingAvg: 8.1,
  ratingCount: 12,
  inWatchlist: null,
};

describe('MovieCard', () => {
  it('links poster and title to the film, named by the title alone', () => {
    renderWithProviders(<MovieCard movie={movie} />);

    const link = screen.getByRole('link', { name: 'Blade Runner' });
    expect(link).toHaveAttribute('href', '/movies/42');
    expect(within(link).getByRole('img', { name: 'Poster for Blade Runner' })).toBeInTheDocument();
  });

  it('shows the year, the first two genres and the rating', () => {
    renderWithProviders(<MovieCard movie={movie} />);

    expect(screen.getByText('1982')).toBeInTheDocument();
    expect(screen.getByText('· Science Fiction, Thriller')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Rated 8.1 out of 10 from 12 ratings' })).toBeVisible();
  });

  it('says so when nobody has rated the film', () => {
    renderWithProviders(<MovieCard movie={{ ...movie, ratingAvg: null, ratingCount: 0 }} />);

    expect(screen.getByRole('img', { name: 'No ratings yet' })).toBeInTheDocument();
  });

  it('renders actions outside the link', async () => {
    renderWithProviders(<MovieCard movie={movie} actions={<button type="button">Save</button>} />);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(screen.getByRole('link')).not.toContainElement(button);
    await expectNoAxeViolations();
  });

  it('names posters for the shared-element transition by film', () => {
    expect(posterTransitionName(42)).toBe('poster-42');
  });
});
