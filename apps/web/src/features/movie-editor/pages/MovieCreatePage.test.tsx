import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CreateMovieInput } from '@/api/types';
import { expectNoAxeViolations } from '@/test/axe';
import { makeMovieDetail, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import {
  creditNames,
  enter,
  fillRequiredFields,
  liveRegionText,
  movieFormHandlers,
  pickPerson,
} from '../test-support';
import { MovieCreatePage } from './MovieCreatePage';

function renderPage() {
  return renderWithProviders(<MovieCreatePage />, {
    route: '/movies/new',
    path: '/movies/new',
    user: testUsers.editor,
  });
}

/** Answers POST /movies like the API and records each body it received. */
function recordCreates(): CreateMovieInput[] {
  const bodies: CreateMovieInput[] = [];
  server.use(
    mockApi.post(
      '/api/v1/movies',
      ({ body }) => {
        bodies.push(body);
        return makeMovieDetail({ id: 77, title: body.title });
      },
      { status: 201 },
    ),
  );
  return bodies;
}

beforeEach(() => {
  server.use(...movieFormHandlers());
});

// Whole-form flows with the picker take a few seconds each in jsdom.
const FORM_FLOW = { timeout: 20_000 };

describe('adding a film', FORM_FLOW, () => {
  it('sends exactly the entered film, then shows its page with a toast', async () => {
    const bodies = recordCreates();
    const { userEvent: user, router } = renderPage();

    await fillRequiredFields(user);
    await user.type(screen.getByRole('textbox', { name: 'Runtime in minutes (optional)' }), '116');
    await user.click(screen.getByRole('checkbox', { name: 'Drama' }));
    await pickPerson(user, { list: 'cast member', search: 'amy', option: 'Amy Adams' });
    await pickPerson(user, {
      list: 'cast member',
      search: 'Michael Stuhlbarg',
      option: 'Add “Michael Stuhlbarg” as a new person',
    });
    // A combobox: the field suggests the languages already in the catalog.
    await enter(
      user,
      screen.getByRole('combobox', { name: 'Original language (optional)' }),
      'English',
    );
    await enter(
      user,
      screen.getByRole('textbox', { name: 'Poster image address (optional)' }),
      'https://upload.wikimedia.org/arrival.jpg',
    );
    await user.click(screen.getByRole('button', { name: 'Add film' }));

    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/movies/77');
    expect(await screen.findByText('“Arrival” is now in the catalog.')).toBeInTheDocument();
    expect(bodies).toEqual([
      {
        title: 'Arrival',
        year: 2016,
        runtimeMinutes: 116,
        overview: 'A linguist works with the military to talk to aliens.',
        genreSlugs: ['drama', 'science-fiction'],
        directors: [{ id: 31 }],
        cast: [{ id: 32 }, { name: 'Michael Stuhlbarg' }],
        language: 'English',
        posterUrl: 'https://upload.wikimedia.org/arrival.jpg',
      },
    ]);
  });

  it('sends one request however often the button is pressed while saving', async () => {
    let requests = 0;
    let respond: () => void = () => {};
    server.use(
      mockApi.post(
        '/api/v1/movies',
        async ({ body }) => {
          requests += 1;
          await new Promise<void>((resolve) => (respond = resolve));
          return makeMovieDetail({ id: 78, title: body.title });
        },
        { status: 201 },
      ),
    );
    const { userEvent: user } = renderPage();
    await fillRequiredFields(user);
    const submit = screen.getByRole('button', { name: 'Add film' });

    await user.click(submit);
    const saving = await screen.findByRole('button', { name: 'Saving…' });
    expect(saving).toHaveAttribute('aria-disabled', 'true');
    await user.click(saving);
    await user.keyboard('{Enter}');
    await user.dblClick(saving);
    respond();

    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});

describe('validation', FORM_FLOW, () => {
  it('lists the problems at the top after a failed submit, focused, with links to the fields', async () => {
    const bodies = recordCreates();
    const { userEvent: user } = renderPage();
    await screen.findByRole('checkbox', { name: 'Drama' });

    await user.click(screen.getByRole('button', { name: 'Add film' }));

    const summary = screen.getByRole('heading', { name: 'There is a problem' }).parentElement;
    expect(summary).toHaveFocus();
    const links = within(summary as HTMLElement)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(links).toEqual([
      'Enter the title.',
      'Enter the release year.',
      'Enter a short summary of the film.',
      'Choose at least one genre.',
      'Add at least one director.',
    ]);
    expect(bodies).toEqual([]);

    await user.click(screen.getByRole('link', { name: 'Enter the release year.' }));
    const year = screen.getByRole('textbox', { name: 'Release year' });
    expect(year).toHaveFocus();
    expect(year).toHaveAttribute('aria-invalid', 'true');
    expect(year).toHaveAccessibleDescription(expect.stringContaining('Enter the release year.'));

    await user.click(screen.getByRole('link', { name: 'Add at least one director.' }));
    expect(screen.getByRole('group', { name: 'Directors' })).toHaveFocus();
  });

  it('checks a field when it loses focus, then on every change after a submit', async () => {
    const { userEvent: user } = renderPage();
    const year = screen.getByRole('textbox', { name: 'Release year' });

    await user.type(year, '1700');
    expect(year).not.toHaveAccessibleDescription(expect.stringContaining('Enter a year'));
    await user.tab();
    expect(year).toHaveAccessibleDescription(expect.stringContaining('Enter a year from 1888'));

    await user.click(screen.getByRole('button', { name: 'Add film' }));
    await user.clear(year);
    await user.type(year, '1982');
    // No blur needed any more: the message goes as soon as the value is valid.
    expect(year).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('link', { name: /Enter a year/ })).not.toBeInTheDocument();
  });

  it('puts server field errors on their fields, including a credit row', async () => {
    server.use(
      mockApi.post(
        '/api/v1/movies',
        () =>
          problem(400, {
            errors: [
              { path: 'title', message: 'title already exists for this year' },
              {
                path: 'cast.1.name',
                message: 'name must be shorter than or equal to 200 characters',
              },
            ],
          }),
        { status: 201 },
      ),
    );
    const { userEvent: user } = renderPage();
    await fillRequiredFields(user);
    await pickPerson(user, { list: 'cast member', search: 'amy', option: 'Amy Adams' });
    await pickPerson(user, {
      list: 'cast member',
      search: 'Somebody New',
      option: 'Add “Somebody New” as a new person',
    });

    await user.click(screen.getByRole('button', { name: 'Add film' }));

    const summary = (await screen.findByRole('heading', { name: 'There is a problem' }))
      .parentElement as HTMLElement;
    await waitFor(() => expect(summary).toHaveFocus());
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Title already exists for this year',
      'Cast member 2 (Somebody New): Name must be shorter than or equal to 200 characters',
    ]);
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription(
      'Title already exists for this year',
    );
    expect(screen.getByRole('button', { name: 'Remove Somebody New' })).toHaveAccessibleDescription(
      'Name must be shorter than or equal to 200 characters',
    );
    expect(
      screen.getByRole('button', { name: 'Remove Amy Adams' }),
    ).not.toHaveAccessibleDescription();
  });

  it('names the accepted poster hosts and refuses another host before sending', async () => {
    const bodies = recordCreates();
    const { userEvent: user } = renderPage();
    const poster = screen.getByRole('textbox', { name: 'Poster image address (optional)' });
    expect(poster).toHaveAccessibleDescription(
      expect.stringContaining('Accepted hosts: upload.wikimedia.org and thumb.wikimedia.org.'),
    );
    await fillRequiredFields(user);

    await enter(user, poster, 'https://example.org/poster.jpg');
    await user.tab();
    expect(poster).toHaveAttribute('aria-invalid', 'true');
    expect(poster).toHaveAccessibleDescription(
      expect.stringContaining(
        'Enter an https:// address on upload.wikimedia.org or thumb.wikimedia.org',
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Add film' }));

    expect(
      await screen.findByRole('link', { name: /Enter an https:\/\/ address on upload/ }),
    ).toBeInTheDocument();
    expect(bodies).toEqual([]);
  });

  it('puts a poster address the server refuses on the poster field', async () => {
    server.use(
      mockApi.post(
        '/api/v1/movies',
        () =>
          problem(400, {
            errors: [
              {
                path: 'posterUrl',
                message:
                  'posterUrl must be an https URL on one of these hosts: upload.wikimedia.org, thumb.wikimedia.org (without a user name, password or port)',
              },
            ],
          }),
        { status: 201 },
      ),
    );
    const { userEvent: user } = renderPage();
    await fillRequiredFields(user);
    const poster = screen.getByRole('textbox', { name: 'Poster image address (optional)' });
    await enter(user, poster, 'https://upload.wikimedia.org/a.jpg');

    await user.click(screen.getByRole('button', { name: 'Add film' }));

    await screen.findByRole('heading', { name: 'There is a problem' });
    expect(poster).toHaveAttribute('aria-invalid', 'true');
    expect(poster).toHaveAccessibleDescription(
      expect.stringContaining('must be an https URL on one of these hosts'),
    );
  });

  it('shows other failures above the form', async () => {
    server.use(mockApi.post('/api/v1/movies', () => problem(503), { status: 201 }));
    const { userEvent: user, router } = renderPage();
    await fillRequiredFields(user);

    await user.click(screen.getByRole('button', { name: 'Add film' }));

    const summary = (await screen.findByRole('heading', { name: 'There is a problem' }))
      .parentElement as HTMLElement;
    expect(summary).toHaveTextContent('Something went wrong on the server');
    expect(router.state.location.pathname).toBe('/movies/new');
    expect(screen.getByRole('button', { name: 'Add film' })).not.toHaveAttribute('aria-disabled');
  });
});

describe('the people picker', FORM_FLOW, () => {
  it('searches as you type and adds the chosen person', async () => {
    const searches: string[] = [];
    server.use(
      mockApi.get('/api/v1/people', ({ query }) => {
        searches.push(query.get('q') ?? '');
        return { items: [{ id: 31, name: 'Denis Villeneuve' }] };
      }),
    );
    const { userEvent: user } = renderPage();

    await pickPerson(user, { list: 'director', search: 'Vill', option: 'Denis Villeneuve' });

    // Debounced: one search for the whole word, not one per letter.
    expect(searches).toEqual(['Vill']);
    expect(creditNames('Directors')).toEqual(['Denis Villeneuve']);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add a director' })).toHaveFocus(),
    );
    expect(liveRegionText()).toBe('Denis Villeneuve added to directors.');
  });

  it('adds someone who is not in the catalog by name', async () => {
    const { userEvent: user } = renderPage();

    await pickPerson(user, {
      list: 'cast member',
      search: 'Tzi Ma',
      option: 'Add “Tzi Ma” as a new person',
    });

    const row = screen.getByRole('button', { name: 'Remove Tzi Ma' }).closest('li') as HTMLElement;
    expect(within(row).getByText('New person')).toBeInTheDocument();
  });

  it('does not offer people who are already in the list', async () => {
    const { userEvent: user } = renderPage();
    await pickPerson(user, { list: 'director', search: 'vill', option: 'Denis Villeneuve' });

    await user.click(screen.getByRole('button', { name: 'Add a director' }));
    await user.type(
      await screen.findByRole('combobox', { name: 'Search for a director by name' }),
      'Denis Villeneuve',
    );

    expect(
      await screen.findByText('Denis Villeneuve is already in this list.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('shows the answer for the latest text when an older search answers late', async () => {
    let releaseFirst: () => void = () => {};
    let firstStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => (firstStarted = resolve));
    let firstAborted: boolean | null = null;
    server.use(
      mockApi.get('/api/v1/people', async ({ query, request }) => {
        if (query.get('q') === 'Den') {
          firstStarted();
          await new Promise<void>((resolve) => (releaseFirst = resolve));
          firstAborted = request.signal.aborted;
          return { items: [{ id: 99, name: 'Dennis Hopper' }] };
        }
        return { items: [{ id: 31, name: 'Denis Villeneuve' }] };
      }),
    );
    const { userEvent: user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add a director' }));
    const searchBox = await screen.findByRole('combobox', {
      name: 'Search for a director by name',
    });

    await user.type(searchBox, 'Den');
    await started;
    await user.type(searchBox, 'is');
    expect(await screen.findByRole('option', { name: 'Denis Villeneuve' })).toBeInTheDocument();
    releaseFirst();

    await waitFor(() => expect(firstAborted).toBe(true));
    expect(screen.queryByRole('option', { name: 'Dennis Hopper' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Denis Villeneuve' })).toBeInTheDocument();
  });

  it('reorders and removes people with the keyboard, keeping focus on the moved person', async () => {
    const { userEvent: user } = renderPage();
    await pickPerson(user, { list: 'cast member', search: 'amy', option: 'Amy Adams' });
    await pickPerson(user, { list: 'cast member', search: 'jer', option: 'Jeremy Renner' });
    await pickPerson(user, { list: 'cast member', search: 'for', option: 'Forest Whitaker' });
    expect(creditNames('Cast')).toEqual(['Amy Adams', 'Jeremy Renner', 'Forest Whitaker']);

    screen.getByRole('button', { name: 'Move Amy Adams down' }).focus();
    await user.keyboard('{Enter}');
    expect(creditNames('Cast')).toEqual(['Jeremy Renner', 'Amy Adams', 'Forest Whitaker']);
    expect(screen.getByRole('button', { name: 'Move Amy Adams down' })).toHaveFocus();

    await user.keyboard(' ');
    expect(creditNames('Cast')).toEqual(['Jeremy Renner', 'Forest Whitaker', 'Amy Adams']);
    // At the bottom "Move down" is disabled, so focus moves to "Move up" of the same person.
    expect(screen.getByRole('button', { name: 'Move Amy Adams up' })).toHaveFocus();
    expect(liveRegionText()).toBe('Amy Adams moved to position 3 of 3.');

    screen.getByRole('button', { name: 'Remove Jeremy Renner' }).focus();
    await user.keyboard('{Enter}');
    expect(creditNames('Cast')).toEqual(['Forest Whitaker', 'Amy Adams']);
    expect(screen.getByRole('button', { name: 'Remove Forest Whitaker' })).toHaveFocus();
  });
});

describe('unsaved changes', FORM_FLOW, () => {
  it('asks before leaving with unsaved changes', async () => {
    const { userEvent: user, router } = renderPage();
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Arriv');

    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/movies/new');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Arriv');

    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Leave without saving',
      }),
    );
    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('leaves without asking when nothing changed', async () => {
    const { userEvent: user } = renderPage();
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
  });

  it('asks the browser to confirm closing the tab only while there are changes', async () => {
    const { userEvent: user } = renderPage();
    const closeTab = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closeTab()).toBe(false);

    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'A');
    expect(closeTab()).toBe(true);

    await user.clear(screen.getByRole('textbox', { name: 'Title' }));
    expect(closeTab()).toBe(false);
  });
});

describe('accessibility', FORM_FLOW, () => {
  it('has no axe violations, empty and with errors', async () => {
    const { userEvent: user } = renderPage();
    await screen.findByRole('checkbox', { name: 'Drama' });
    await expectNoAxeViolations();

    await user.click(screen.getByRole('button', { name: 'Add film' }));
    await screen.findByRole('heading', { name: 'There is a problem' });
    await expectNoAxeViolations();
  });

  it('has no axe violations with the people picker open', async () => {
    const { userEvent: user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add a director' }));
    await user.type(
      await screen.findByRole('combobox', { name: 'Search for a director by name' }),
      'Den',
    );
    await screen.findByRole('option', { name: 'Denis Villeneuve' });
    await expectNoAxeViolations();
  });
});
