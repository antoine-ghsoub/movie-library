import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { pickPosterStyle } from '@/components/media/generated-poster-style';
import { PosterImage } from '@/components/media/PosterImage';
import { PosterModeContext } from '@/components/media/poster-mode';

const POSTER = 'https://upload.wikimedia.org/wikipedia/en/c/c3/Alien_movie_poster.jpg';

function poster() {
  return screen.getByRole('img', { name: 'Poster for Alien' });
}

describe('PosterImage', () => {
  it('loads the image lazily, without a referrer, and fades it in once loaded', () => {
    render(<PosterImage title="Alien" year={1979} src={POSTER} />);

    const image = poster();
    expect(image.tagName).toBe('IMG');
    expect(image).toHaveAttribute('src', POSTER);
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(image).toHaveAttribute('width', '300');
    expect(image).toHaveAttribute('height', '450');
    expect(image).toHaveClass('opacity-0');

    fireEvent.load(image);

    expect(poster()).toHaveClass('opacity-100');
    expect(poster().closest('[data-slot="poster"]')).toHaveAttribute('data-status', 'loaded');
  });

  it('loads eagerly with high priority for posters above the fold', () => {
    render(<PosterImage title="Alien" src={POSTER} priority />);

    expect(poster()).toHaveAttribute('loading', 'eager');
    expect(poster()).toHaveAttribute('fetchpriority', 'high');
  });

  it('replaces a poster that fails to load with a generated one', () => {
    render(<PosterImage title="Alien" year={1979} src={POSTER} />);

    fireEvent.error(poster());

    expect(poster().tagName).toBe('DIV');
    expect(screen.getByText('Alien')).toBeInTheDocument();
    expect(screen.getByText('1979')).toBeInTheDocument();
  });

  it('generates a poster when there is no URL', () => {
    render(<PosterImage title="Alien" src={null} />);
    expect(poster()).toHaveAttribute('data-palette');
  });

  it('generates posters when asked to, by prop or app-wide', () => {
    const { unmount } = render(<PosterImage title="Alien" src={POSTER} forceGenerated />);
    expect(screen.queryByRole('img', { name: 'Poster for Alien' })?.tagName).toBe('DIV');
    unmount();

    render(
      <PosterModeContext value={{ forceGenerated: true }}>
        <PosterImage title="Alien" src={POSTER} />
      </PosterModeContext>,
    );
    expect(poster().tagName).toBe('DIV');
    expect(document.querySelector('img')).toBeNull();
  });

  it('starts again when the URL changes after an error', () => {
    const { rerender } = render(<PosterImage title="Alien" src={POSTER} />);
    fireEvent.error(poster());

    rerender(<PosterImage title="Alien" src={`${POSTER}?v=2`} />);

    expect(poster().tagName).toBe('IMG');
  });
});

describe('generated poster style', () => {
  it('always picks the same colours and pattern for a title', () => {
    const { unmount } = render(<PosterImage title="The Third Man" src={null} />);
    const first = screen.getByRole('img', { name: 'Poster for The Third Man' });
    const style = [first.dataset.palette, first.dataset.pattern, first.style.backgroundColor];
    unmount();

    render(<PosterImage title="The Third Man" src={null} />);
    const second = screen.getByRole('img', { name: 'Poster for The Third Man' });
    expect([second.dataset.palette, second.dataset.pattern, second.style.backgroundColor]).toEqual(
      style,
    );
  });

  it('ignores case and surrounding spaces, and varies between titles', () => {
    expect(pickPosterStyle('  alien ')).toEqual(pickPosterStyle('Alien'));
    expect(pickPosterStyle('Alien')).toMatchInlineSnapshot(`
      {
        "palette": {
          "background": "#3c1f46",
          "foreground": "#eac26c",
          "name": "plum",
        },
        "pattern": "rings",
      }
    `);

    const titles = ['Alien', 'Heat', 'Vertigo', 'Ran', 'Persona', 'Amélie', 'Ikiru', 'Up'];
    const palettes = new Set(titles.map((title) => pickPosterStyle(title).palette.name));
    expect(palettes.size).toBeGreaterThan(3);
  });
});
