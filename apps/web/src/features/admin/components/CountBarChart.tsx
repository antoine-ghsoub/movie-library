import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';

export interface CountDatum {
  label: string;
  count: number;
}

interface CountBarChartProps {
  data: CountDatum[];
  /** Columns rise from the x axis; bars grow sideways from category labels (long names). */
  orientation: 'columns' | 'bars';
}

// Design tokens, so the charts follow the light and dark themes.
const TICK = { fill: 'var(--color-muted-foreground)', fontSize: 12 };
const VALUE_LABEL = { fill: 'var(--color-foreground)', fontSize: 12 };

/**
 * One series of counts as a bar chart. Every bar carries its value as text, so nothing depends
 * on colour. Static: no JavaScript animation (motion is CSS only in this app) and no hover
 * tooltip, since the figure's data table is the accessible way to the numbers.
 *
 * Loaded on demand (see ChartFigure), so recharts stays out of the first download.
 */
export function CountBarChart({ data, orientation }: CountBarChartProps) {
  const bars = orientation === 'bars';
  return (
    <BarChart
      data={data}
      layout={bars ? 'vertical' : 'horizontal'}
      responsive
      style={{ width: '100%', height: '100%' }}
      margin={
        bars ? { top: 4, right: 40, bottom: 4, left: 4 } : { top: 20, right: 8, bottom: 4, left: 0 }
      }
      accessibilityLayer={false}
    >
      <CartesianGrid
        stroke="var(--color-border)"
        vertical={bars}
        horizontal={!bars}
        strokeDasharray="3 3"
      />
      {bars ? (
        <>
          <XAxis type="number" allowDecimals={false} tick={TICK} stroke="var(--color-border)" />
          <YAxis
            type="category"
            dataKey="label"
            width={120}
            interval={0}
            tick={TICK}
            stroke="var(--color-border)"
          />
        </>
      ) : (
        <>
          <XAxis dataKey="label" interval={0} tick={TICK} stroke="var(--color-border)" />
          <YAxis allowDecimals={false} width={44} tick={TICK} stroke="var(--color-border)" />
        </>
      )}
      <Bar dataKey="count" fill="var(--color-primary)" radius={2} isAnimationActive={false}>
        <LabelList dataKey="count" position={bars ? 'right' : 'top'} style={VALUE_LABEL} />
      </Bar>
    </BarChart>
  );
}
