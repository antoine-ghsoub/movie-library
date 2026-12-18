import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { AdminRuntime } from '@/api';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBytes, formatCount, formatDuration, formatTime } from '@/features/admin/format';
import { RUNTIME_REFRESH_MS, runtimeQueryOptions } from '@/features/admin/queries';

const NOT_AVAILABLE = 'Not available';

function Group({ title, rows }: { title: string; rows: [label: string, value: ReactNode][] }) {
  return (
    <section className="grid content-start gap-3 rounded-xl border border-border bg-card p-4">
      <h4 className="font-semibold">{title}</h4>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tnum text-right break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The cgroup figures exist only inside a container (null elsewhere). A null limit next to a
 * known current value means the container has no memory limit.
 */
function containerLimit(cgroup: AdminRuntime['cgroup']): string {
  if (cgroup.limitBytes !== null) return formatBytes(cgroup.limitBytes);
  return cgroup.currentBytes === null ? NOT_AVAILABLE : 'No limit';
}

function bytesOrNotAvailable(bytes: number | null): string {
  return bytes === null ? NOT_AVAILABLE : formatBytes(bytes);
}

function RuntimeGroups({ runtime }: { runtime: AdminRuntime }) {
  const { cgroup, memory, database, eventLoopDelay, ai } = runtime;
  const commit = runtime.gitSha !== 'unknown' ? runtime.gitSha : null;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Group
        title="Build"
        rows={[
          ['Version', runtime.version],
          [
            'Commit',
            commit ? (
              <abbr title={commit} className="font-mono no-underline">
                {commit.slice(0, 7)}
              </abbr>
            ) : (
              'Not recorded'
            ),
          ],
          ['Node.js', runtime.nodeVersion],
          ['Uptime', formatDuration(runtime.uptimeSeconds)],
        ]}
      />
      <Group
        title="Memory"
        rows={[
          ['Container, in use', bytesOrNotAvailable(cgroup.currentBytes)],
          ['Container, peak', bytesOrNotAvailable(cgroup.peakBytes)],
          ['Container, limit', containerLimit(cgroup)],
          ['Process (RSS)', formatBytes(memory.rssBytes)],
          [
            'JavaScript heap',
            `${formatBytes(memory.heapUsedBytes)} of ${formatBytes(memory.heapTotalBytes)}`,
          ],
        ]}
      />
      <Group
        title="Database and event loop"
        rows={[
          ['Database file', formatBytes(database.fileBytes)],
          ['Write-ahead log', formatBytes(database.walBytes)],
          ['Event loop delay, median', `${eventLoopDelay.p50Ms.toFixed(1)} ms`],
          ['Event loop delay, 99th percentile', `${eventLoopDelay.p99Ms.toFixed(1)} ms`],
        ]}
      />
      <Group
        title="AI search"
        rows={[
          [
            'Mode',
            ai.mode === 'live'
              ? 'Live AI endpoint'
              : ai.mode === 'disabled'
                ? 'Off (no AI endpoint set); searches use the built-in rules'
                : 'Local stand-in (no AI endpoint set)',
          ],
          ['Calls since start', formatCount(ai.calls)],
          ['Failed calls', formatCount(ai.failures)],
          ['Answered from cache', formatCount(ai.cacheHits)],
          ['Waiting in the queue', formatCount(ai.queued)],
          ['Answered by the built-in rules instead', formatCount(ai.fallbacks)],
        ]}
      />
    </div>
  );
}

/**
 * GET /admin/runtime, polled every 15 seconds while the tab is visible (React Query pauses
 * the interval in background tabs).
 */
export function RuntimePanel() {
  const runtime = useQuery(runtimeQueryOptions);

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        {runtime.data
          ? `Updated at ${formatTime(runtime.dataUpdatedAt)}. Refreshes every ${RUNTIME_REFRESH_MS / 1000} seconds.`
          : `Refreshes every ${RUNTIME_REFRESH_MS / 1000} seconds.`}
        {runtime.isRefetchError && ' The last refresh failed; these figures may be out of date.'}
      </p>
      {runtime.data ? (
        <RuntimeGroups runtime={runtime.data} />
      ) : runtime.isError ? (
        <ErrorState
          size="inline"
          title="Could not load the server figures"
          onRetry={() => void runtime.refetch()}
          isRetrying={runtime.isFetching}
        />
      ) : (
        <LoadingRegion label="Loading the server figures…">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-40" />
            ))}
          </div>
        </LoadingRegion>
      )}
    </div>
  );
}
