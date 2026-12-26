import { Change } from '../../components/Change'
import { t } from '../../lib/i18n'
import { compare, formats, type Comparable, type Kind } from './metrics'

interface ComparisonProps {
  kind: Kind
  value: number | null
  before: number | null
  comparable: Comparable
  // On the dark card, where the colors for better and worse cannot be read.
  onDark?: boolean
}

// The line below a figure: how far it is from the previous period.
export function Comparison({ kind, value, before, comparable, onDark = false }: ComparisonProps) {
  const quiet = onDark ? undefined : 'text-redup'
  const result = compare(kind, value, before, comparable)
  if (result === 'nothing') return <p className={quiet}>{t('kpi.nothingBefore')}</p>
  // The page says so once, below the period.
  if (result === 'early') return null
  if (result === 'alike') return <p className={quiet}>{t('kpi.alike')}</p>
  const from = before === null ? '' : formats[kind](before)
  if (result === 'uncountable') return <p className={quiet}>{t('kpi.before', { value: from })}</p>
  return (
    <p>
      <Change value={result.text} direction={result.direction} colored={!onDark} />{' '}
      {t('kpi.from', { value: from })}
    </p>
  )
}
