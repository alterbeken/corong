import { Change } from '../../components/Change'
import { t } from '../../lib/i18n'
import { difference, formats, type Kind } from './metrics'

interface ComparisonProps {
  kind: Kind
  value: number | null
  before: number | null
  young: boolean
}

// The line below a figure: how far it is from the previous period.
export function Comparison({ kind, value, before, young }: ComparisonProps) {
  if (before === null) return <p className="text-karbon">{t('kpi.nothingBefore')}</p>
  const change = difference(kind, value, before, young)
  const from = formats[kind](before)
  if (change === undefined) {
    return <p className="text-karbon">{t('kpi.before', { value: from })}</p>
  }
  return (
    <p>
      <Change value={change.text} direction={change.direction} /> {t('kpi.from', { value: from })}
    </p>
  )
}
