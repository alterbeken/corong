import { t } from '../lib/i18n'

interface ChangeProps {
  // Already formatted with its sign, for example "+11,2%".
  value: string
  // Up isn't always good: a slower first contact is a plus sign and worse.
  // Left out when it is too early to call the change either.
  direction?: 'better' | 'worse' | 'same'
  // Off where the colors cannot be read. The word stays.
  colored?: boolean
}

const colors = { better: 'font-semibold text-baik', worse: 'font-semibold text-buruk', same: '' }

export function Change({ value, direction, colored = true }: ChangeProps) {
  return (
    <span className={colored && direction ? colors[direction] : undefined}>
      {value}
      {direction !== undefined && direction !== 'same' && ` ${t(`change.${direction}`)}`}
    </span>
  )
}
