import { useRef, useState } from 'react'

import { Button } from '../../components/Button'
import { TextField } from '../../components/TextField'
import { isDay } from '../../lib/calendar'
import { formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Period } from '../../lib/quarters'

interface NarrowFormProps {
  id: string
  period: Period
  // The first and the last day that can be picked.
  within: Period
  onApply: (period: Period) => void
}

type Problems = Partial<Record<keyof Period, string>>

function problemsOf({ from, to }: Period, within: Period): Problems {
  const problemOf = (day: string) => {
    if (!isDay(day)) return t('period.missing')
    if (day >= within.from && day <= within.to) return undefined
    return t('period.outside', { days: formatDays(within.from, within.to) })
  }
  const problems = { from: problemOf(from), to: problemOf(to) }
  if (problems.from === undefined && problems.to === undefined && to < from) {
    return { to: t('filter.toBeforeFrom') }
  }
  return problems
}

// Has a button, because a report takes the server a while and should not start while
// someone is still typing.
export function NarrowForm({ id, period, within, onApply }: NarrowFormProps) {
  const [draft, setDraft] = useState(period)
  const [shown, setShown] = useState(period)
  const [problems, setProblems] = useState<Problems>({})
  const form = useRef<HTMLFormElement>(null)
  if (period.from !== shown.from || period.to !== shown.to) {
    setShown(period)
    setDraft(period)
    setProblems({})
  }

  const field = (name: keyof Period) => (
    <TextField
      label={t(`filter.${name}`)}
      type="date"
      min={within.from}
      max={within.to}
      value={draft[name]}
      error={problems[name]}
      onChange={({ target }) => {
        setDraft({ ...draft, [name]: target.value })
      }}
    />
  )

  return (
    <form
      id={id}
      ref={form}
      noValidate
      aria-label={t('period.narrow')}
      onSubmit={(event) => {
        event.preventDefault()
        const found = problemsOf(draft, within)
        setProblems(found)
        if (found.from === undefined && found.to === undefined) onApply(draft)
        else {
          const [first, last] = form.current?.querySelectorAll('input') ?? []
          ;(found.from === undefined ? last : first)?.focus()
        }
      }}
      className="flex flex-wrap items-start gap-x-4 gap-y-3"
    >
      <div className="grid grid-cols-2 items-start gap-x-3 max-sm:w-full">
        {field('from')}
        {field('to')}
      </div>
      <div className="sm:pt-6.75">
        <Button type="submit">{t('period.apply')}</Button>
      </div>
    </form>
  )
}
