import { t } from '../lib/i18n'

interface ChangeProps {
  // Already formatted with its sign, for example "+11,2%".
  value: string
  // Up isn't always good: a slower first contact is a plus sign and worse.
  // Left out when it is too early to call the change either.
  direction?: 'better' | 'worse' | 'same'
}

const colors = { better: 'text-lunas', worse: 'text-stempel', same: '' }

export function Change({ value, direction }: ChangeProps) {
  return (
    <span className={direction && colors[direction]}>
      {value}
      {direction !== undefined && direction !== 'same' && (
        <span className="sr-only"> {t(`change.${direction}`)}</span>
      )}
    </span>
  )
}
