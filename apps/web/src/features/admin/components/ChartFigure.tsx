import { lazy, Suspense, useId } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { CountDatum } from '@/features/admin/components/CountBarChart';
import { formatCount } from '@/features/admin/format';
import { cn } from '@/lib/utils';

// recharts is large; it downloads only when a chart is first shown.
const CountBarChart = lazy(async () => ({
  default: (await import('@/features/admin/components/CountBarChart')).CountBarChart,
}));

interface ChartFigureProps {
  title: string;
  /** Header of the first table column, e.g. "Decade". */
  categoryLabel: string;
  /** Header of the count column, e.g. "Films". */
  countLabel: string;
  data: CountDatum[];
  orientation: 'columns' | 'bars';
  /** Tailwind height class for the plot area. */
  heightClass?: string;
}

/** "Highest: 2000s, 84." The one-line reading of the chart for everyone. */
function summarise(data: CountDatum[], countLabel: string): string {
  const highest = data.reduce<CountDatum | null>(
    (best, datum) => (best === null || datum.count > best.count ? datum : best),
    null,
  );
  if (!highest || highest.count === 0) return 'Nothing to show yet.';
  return `Highest: ${highest.label}, ${formatCount(highest.count)} ${countLabel.toLowerCase()}.`;
}

/**
 * A chart with its text alternative: a caption with the main reading, and the full numbers in
 * a data table behind a "Show the numbers" disclosure. The drawing itself is hidden from
 * assistive technology, which gets the table instead.
 */
export function ChartFigure({
  title,
  categoryLabel,
  countLabel,
  data,
  orientation,
  heightClass = 'h-64',
}: ChartFigureProps) {
  const titleId = useId();
  return (
    <figure
      aria-labelledby={titleId}
      className="grid min-w-0 gap-3 rounded-xl border border-border bg-card p-4"
    >
      <figcaption className="grid gap-1">
        <h4 id={titleId} className="font-semibold">
          {title}
        </h4>
        <p className="text-sm text-muted-foreground">{summarise(data, countLabel)}</p>
      </figcaption>
      <div aria-hidden className={cn('min-w-0', heightClass)}>
        <Suspense fallback={<Skeleton className="size-full" />}>
          <CountBarChart data={data} orientation={orientation} />
        </Suspense>
      </div>
      <details className="text-sm">
        <summary className="inline-flex min-h-6 cursor-pointer items-center font-medium text-primary">
          Show the numbers
        </summary>
        <Table className="mt-2">
          <TableCaption className="sr-only">{title}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{categoryLabel}</TableHead>
              <TableHead scope="col" className="text-right">
                {countLabel}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((datum) => (
              <TableRow key={datum.label}>
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {datum.label}
                </th>
                <TableCell className="tnum text-right">{formatCount(datum.count)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </figure>
  );
}
