import {
  CartesianGrid,
  Line,
  LineChart as Chart,
  Tooltip,
  XAxis,
  YAxis,
  type DotItemDotProps,
} from 'recharts'

import { axisTicks } from './axisTicks'

export interface Point {
  // Below the axis. Can be empty.
  label: string
  // The whole name of the point, for the tooltip and the table.
  title: string
  value: number | null
  previousLabel: string
  previousTitle: string
  previous: number | null
}

export interface Axis {
  // The axis counts in this many of the values' unit, for example 60 for
  // minutes when the values are seconds.
  unit: number
  name?: string
  whole?: boolean
  format: (value: number) => string
}

export interface LineChartProps {
  // Read out when the chart gets the focus.
  title: string
  points: Point[]
  current: string
  // Left out when there is only one period to draw.
  previous?: string
  axis: Axis
  format: (value: number) => string
}

const text = { fill: 'var(--color-redup)', fontSize: 'var(--text-label)' }
const previousDash = '5 3'

function LineKey({ dashed = false }: { dashed?: boolean }) {
  return (
    <svg width="24" height="8" aria-hidden="true" className="inline-block align-middle">
      <line
        x2="24"
        y1="4"
        y2="4"
        strokeWidth="2"
        stroke={`var(--color-${dashed ? 'tepi' : 'aksen'})`}
        strokeDasharray={dashed ? previousDash : undefined}
      />
    </svg>
  )
}

const shown = (value: number | null, format: LineChartProps['format']) =>
  value === null ? '\u2013' : format(value)

function Reading({ point, format }: { point: Point; format: LineChartProps['format'] }) {
  return (
    <div role="status" className="rounded-unsur border border-tepi bg-kartu px-3 py-2 text-label">
      {point.title !== '' && (
        <p>
          <LineKey /> <strong className="tabular-nums">{shown(point.value, format)}</strong>{' '}
          {point.title}
        </p>
      )}
      {point.previousTitle !== '' && (
        <p className="text-redup">
          <LineKey dashed />{' '}
          <strong className="tabular-nums">{shown(point.previous, format)}</strong>{' '}
          {point.previousTitle}
        </p>
      )}
    </div>
  )
}

// This period, usually against the previous one. Loaded on demand, see lineChartCode.
export function LineChart({ title, points, current, previous, axis, format }: LineChartProps) {
  const values = points.map(({ value }) => value)
  const highest = Math.max(0, ...values.map((value) => value ?? 0))
  const peak = highest > 0 ? values.indexOf(highest) : -1

  // A line needs two points. Without a dot, one between two gaps is invisible.
  const alone = (series: (number | null)[], index: number) =>
    (series[index - 1] ?? null) === null && (series[index + 1] ?? null) === null
  const previousValues = points.map((point) => point.previous)
  const top = Math.max(highest, ...previousValues.map((value) => value ?? 0))
  const ticks = axisTicks(top / axis.unit, axis.whole)

  const dot =
    (series: (number | null)[], color: string, marked: number) =>
    ({ cx, cy, index }: DotItemDotProps) => {
      const visible = (series[index] ?? null) !== null && (index === marked || alone(series, index))
      if (!visible || cx === undefined || cy === undefined) return <g key={index} />
      const place = points.length < 2 ? 0.5 : index / (points.length - 1)
      return (
        <g key={index}>
          <circle cx={cx} cy={cy} r={4} fill={color} stroke="var(--color-kartu)" strokeWidth={2} />
          {index === marked && (
            <text
              x={cx}
              y={cy - 10}
              textAnchor={place < 0.15 ? 'start' : place > 0.85 ? 'end' : 'middle'}
              fill="var(--color-tinta)"
              stroke="var(--color-kartu)"
              strokeWidth={4}
              paintOrder="stroke"
              className="text-label font-semibold"
            >
              {format(highest)}
            </text>
          )}
        </g>
      )
    }

  const inUnits = (value: number | null) => (value === null ? null : value / axis.unit)
  const line = { type: 'linear', strokeWidth: 2.5, isAnimationActive: false } as const

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-x-5 text-label">
        <li>
          <LineKey /> {current}
        </li>
        {previous !== undefined && (
          <li className="text-redup">
            <LineKey dashed /> {previous}
          </li>
        )}
      </ul>
      <Chart
        responsive
        className="h-64 w-full"
        title={title}
        data={points}
        margin={{ top: 24, right: 12, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--color-garis)" />
        <XAxis
          tickFormatter={(index: number) => points[index]?.label ?? ''}
          tick={text}
          tickLine={false}
          tickMargin={8}
          stroke="var(--color-tepi)"
          interval="equidistantPreserveStart"
          minTickGap={24}
        />
        <YAxis
          width="auto"
          ticks={ticks}
          domain={[0, ticks.at(-1) ?? 1]}
          tickFormatter={axis.format}
          tick={text}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: 'var(--color-tepi)' }}
          content={({ active, activeIndex }) => {
            const point = points[Number(activeIndex)]
            return active && point !== undefined ? <Reading point={point} format={format} /> : null
          }}
        />
        {previous !== undefined && (
          <Line
            {...line}
            dataKey={(point: Point) => inUnits(point.previous)}
            name={previous}
            stroke="var(--color-tepi)"
            strokeDasharray={previousDash}
            dot={dot(previousValues, 'var(--color-tepi)', -1)}
            activeDot={{ r: 4, fill: 'var(--color-tepi)' }}
          />
        )}
        <Line
          {...line}
          dataKey={(point: Point) => inUnits(point.value)}
          name={current}
          stroke="var(--color-aksen)"
          dot={dot(values, 'var(--color-aksen)', peak)}
          activeDot={{ r: 4, fill: 'var(--color-aksen)' }}
        />
      </Chart>
    </div>
  )
}
