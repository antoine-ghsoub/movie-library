import { useMeta } from '@/api/queries';
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

/** Builds without a known value report "unknown" (APP_VERSION and GIT_SHA unset). */
function known(value: string): string | null {
  return value && value !== 'unknown' ? value : null;
}

/** What the app is, data credits and the running version. Linked from the header. */
export function AboutPage() {
  usePageTitle('About & credits');
  const meta = useMeta();
  const version = known(meta.version);
  const commit = known(meta.gitSha);

  return (
    <article className="mx-auto grid max-w-2xl gap-10 py-4">
      <header className="grid gap-3">
        <PageHeading>About Movie Library</PageHeading>
        <p className="text-lg text-muted-foreground">
          A small film library: browse and search about 500 films, keep a watchlist, rate and
          review. Editors look after the catalog and moderate reviews; admins manage accounts and
          can see an audit log. An optional AI helper turns a sentence into search filters.
        </p>
      </header>

      <section aria-labelledby="credits-heading" className="grid gap-3">
        <h2 id="credits-heading" className="font-display text-2xl font-semibold tracking-tight">
          Credits
        </h2>
        <p className="leading-relaxed">
          Film data from Wikidata (CC0). Summaries from English Wikipedia, licensed CC BY-SA 4.0;
          each film links to its source article. Poster images are loaded from Wikimedia servers and
          remain the property of their respective copyright holders; used here for identification in
          a non-commercial demo.
        </p>
        <p className="text-sm text-muted-foreground">
          Ratings and reviews come from clearly labelled demo accounts, so sorting and filtering by
          rating have something to work with.
        </p>
      </section>

      <section aria-labelledby="version-heading" className="grid gap-3">
        <h2 id="version-heading" className="font-display text-2xl font-semibold tracking-tight">
          Version
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Version</dt>
          <dd className="tnum">{version ?? 'Development build'}</dd>
          <dt className="text-muted-foreground">Commit</dt>
          <dd className="tnum font-mono">
            {commit ? (
              <abbr title={commit} className="no-underline">
                {commit.slice(0, 7)}
              </abbr>
            ) : (
              'Not recorded'
            )}
          </dd>
        </dl>
      </section>
    </article>
  );
}
