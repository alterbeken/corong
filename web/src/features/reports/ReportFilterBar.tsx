import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { Button } from '../../components/Button'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { isDay } from '../../lib/calendar'
import { formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { withFilter } from '../leads/filters'
import { ReferenceFilters } from '../reference/ReferenceFilters'
import {
  lastDays,
  leadsPath,
  periodProblem,
  presets,
  previousPeriod,
  reportSearch,
  withoutFilters,
  withPeriod,
  type Period,
} from './filters'
import { useReportFilters } from './useReportFilters'

interface PeriodFormProps {
  id: string
  period: Period
  today: string
  onApply: (period: Period) => void
}

// Has a button, because a long period takes the server a while and should not
// start while someone is still typing.
function PeriodForm({ id, period, today, onApply }: PeriodFormProps) {
  const [draft, setDraft] = useState(period)
  const [shown, setShown] = useState(period)
  const [problem, setProblem] = useState<ReturnType<typeof periodProblem>>()
  const form = useRef<HTMLFormElement>(null)
  if (period.from !== shown.from || period.to !== shown.to) {
    setShown(period)
    setDraft(period)
    setProblem(undefined)
  }
  const missing = (day: string) => problem === 'missing' && !isDay(day)

  return (
    <form
      id={id}
      ref={form}
      noValidate
      aria-label={t('period.custom')}
      onSubmit={(event) => {
        event.preventDefault()
        const found = periodProblem(draft, today)
        setProblem(found)
        if (found === undefined) onApply(draft)
        else {
          const [first, last] = form.current?.querySelectorAll('input') ?? []
          const wrong = found === 'missing' && !isDay(draft.from) ? first : last
          wrong?.focus()
        }
      }}
      className="flex flex-wrap items-start gap-x-4 gap-y-3"
    >
      <TextField
        label={t('filter.from')}
        type="date"
        value={draft.from}
        error={missing(draft.from) ? t('period.missing') : undefined}
        onChange={({ target }) => {
          setDraft({ ...draft, from: target.value })
        }}
      />
      <TextField
        label={t('filter.to')}
        type="date"
        value={draft.to}
        error={
          problem === 'backwards'
            ? t('filter.toBeforeFrom')
            : problem === 'tooLong'
              ? t('period.tooLong')
              : problem === 'future'
                ? t('period.future')
                : missing(draft.to)
                  ? t('period.missing')
                  : undefined
        }
        onChange={({ target }) => {
          setDraft({ ...draft, to: target.value })
        }}
      />
      <div className="sm:pt-6.5">
        <Button type="submit">{t('period.apply')}</Button>
      </div>
    </form>
  )
}

// For screen readers. The words about loading go away without a sound when the numbers
// are there. Only for numbers that were not there before, not when they are refreshed.
function LoadedNote() {
  const reports = { queryKey: ['leads'], type: 'active' } as const
  const loading =
    useIsFetching({
      ...reports,
      predicate: ({ state }) => state.status === 'pending',
    }) > 0
  const [hasLoaded, setHasLoaded] = useState(false)
  if (loading && !hasLoaded) setHasLoaded(true)
  // A failure says so itself.
  const failed = useQueryClient()
    .getQueryCache()
    .findAll(reports)
    .some(({ state }) => state.status === 'error')
  return (
    <p role="status" className="sr-only">
      {hasLoaded && !loading && !failed && t('report.loaded')}
    </p>
  )
}

const presetLabel = (days: number) =>
  days === 365 ? t('period.year') : t('period.days', { count: days })

// Scopes everything below it. All of it lives in the address.
export function ReportFilterBar({ api }: { api: Api }) {
  const { filters, params, changeParams, today } = useReportFilters()
  const { from, to } = filters
  const chosen = presets.find((days) => to === today && lastDays(days, today).from === from)
  const [open, setOpen] = useState(chosen === undefined)
  const formId = useId()
  const periods = useRef<HTMLFieldSetElement>(null)
  const previous = previousPeriod(filters)

  const showPeriod = (period: Period) => {
    changeParams((current) => withPeriod(current, period, today))
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="search"
        aria-label={t('report.filter')}
        className="flex flex-col gap-4 border-y border-karbon py-4"
      >
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <fieldset ref={periods} className="min-w-0">
            <legend className="pb-1 font-semibold">{t('period.label')}</legend>
            <div className="flex flex-wrap gap-2">
              {presets.map((days) => (
                <Button
                  key={days}
                  variant={days === chosen ? 'primary' : 'secondary'}
                  aria-pressed={days === chosen}
                  onClick={() => {
                    setOpen(false)
                    showPeriod(lastDays(days, today))
                  }}
                >
                  {presetLabel(days)}
                </Button>
              ))}
              <Button
                variant={chosen === undefined ? 'primary' : 'secondary'}
                aria-expanded={open}
                aria-controls={formId}
                onClick={() => {
                  setOpen(!open)
                }}
              >
                {t('period.custom')}
              </Button>
            </div>
          </fieldset>
          <div className="grid grow grid-cols-2 items-start gap-x-4 sm:max-w-md">
            <ReferenceFilters
              api={api}
              sourceId={filters.source_id}
              partnerId={filters.partner_id}
              onChange={(name, id) => {
                changeParams((current) => withFilter(current, name, id))
              }}
            />
          </div>
          {reportSearch(params.toString()) !== '' && (
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false)
                changeParams(withoutFilters)
                // This button is about to disappear.
                periods.current?.querySelector('button')?.focus()
              }}
            >
              {t('filter.clear')}
            </Button>
          )}
        </div>
        {open && (
          <PeriodForm id={formId} period={{ from, to }} today={today} onApply={showPeriod} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-6">
        <p role="status">
          {t('report.period', {
            current: formatDays(from, to),
            previous: formatDays(previous.from, previous.to),
          })}
        </p>
        <LoadedNote />
        <TextLink to={leadsPath(filters)}>{t('report.openLeads')}</TextLink>
      </div>
    </div>
  )
}
