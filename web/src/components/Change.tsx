import { t } from '../lib/i18n'

interface ChangeProps {
  // Already formatted with its sign, for example "+11,2%".
  value: string
  // Up isn't always good: a slower first contact is a plus sign and worse.
  direction: 'better' | 'worse' | 'same'
}

const colors = { better: 'text-lunas', worse: 'text-stempel', same: '' }

export function Change({ value, direction }: ChangeProps) {
  return (
    <span className={colors[direction]}>
      {value}
      {direction !== 'same' && <span className="sr-only"> {t(`change.${direction}`)}</span>}
    </span>
  )
}
