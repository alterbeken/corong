import { Table, type Column } from '../../components/Table'
import { formatNumber, formatPercent, formatSignedNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { drops } from './funnelSteps'
import type { Funnel } from './queries'

interface Line {
  label: string
  count: string
  share: string
}

const columns: Column<Line>[] = [
  { header: t('funnel.stage'), cell: ({ label }) => label },
  { header: t('funnel.count'), numeric: true, cell: ({ count }) => count },
  { header: t('funnel.fromPrevious'), numeric: true, cell: ({ share }) => share },
]

const share = (ratio: number | null | undefined) =>
  ratio === null || ratio === undefined ? '' : formatPercent(ratio)

// The funnel as a sum on a receipt: what came in, what dropped out, what is left.
export function FunnelSummary({ funnel }: { funnel: Funnel }) {
  const won = funnel.stages.at(-1)
  const lines = [
    { label: t('funnel.in'), count: formatNumber(funnel.stages[0]?.reached ?? 0), share: '' },
    ...drops(funnel).map((drop) => ({
      label: drop.largest ? t('funnel.largest', { drop: drop.label }) : drop.label,
      count: formatSignedNumber(-drop.count),
      share: share(drop.share),
    })),
  ]
  return (
    <Table
      caption={t('funnel.caption')}
      columns={columns}
      rows={lines}
      rowKey={({ label }) => label}
      result={{
        label: t('stage.won'),
        count: formatNumber(won?.reached ?? 0),
        share: share(won?.from_previous),
      }}
      narrow="table"
    />
  )
}
