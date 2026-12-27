import { useQuery } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { controlClass } from '../../components/controlClass'
import { openedClass } from '../../components/filterBarClass'
import { segmentClass, segmentsClass } from '../../components/segmentClass'
import type { Api } from '../../lib/api/client'
import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import {
  datesOf,
  hasBegun,
  isNarrowed,
  isSameQuarter,
  quarterIn,
  quarterInYear,
  quarterNumbers,
  quarterOf,
  untilToday,
  usualPeriod,
  yearsToPick,
  type Period,
  type Quarter,
} from '../../lib/quarters'
import { oldestLeadQuery } from '../leads/queries'
import { NarrowForm } from './NarrowForm'
import { daysText, periodName, wholeQuarterIn, type ShownPeriod } from './periodText'

function Arrow({ up }: { up: boolean }) {
  return (
    <svg
      width="12"
      height="8"
      viewBox="0 0 12 8"
      aria-hidden="true"
      className={`ml-2 inline-block ${up ? 'rotate-180' : ''}`}
    >
      <path
        d="M1.5 1.5L6 6l4.5-4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface PeriodPickerProps {
  api: Api
  period: ShownPeriod
  today: string
  onPick: (period: Period) => void
  // Only the list of leads has it.
  onAllTime?: () => void
}

// The year, its quarters, and two days within one of them. The same for every report and the
// list of leads. On phones a button with the name of the period opens it.
export function PeriodPicker({ api, period, today, onPick, onAllTime }: PeriodPickerProps) {
  const { timezone } = useMe().organization
  // Until it is there, and if it fails, there are fewer years to pick.
  const { data: oldest } = useQuery(oldestLeadQuery(api))
  const [open, setOpen] = useState(false)
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const quarters = useRef<HTMLDivElement>(null)
  const narrow = useRef<HTMLButtonElement>(null)

  const { from, to } = period
  const dated = from === undefined || to === undefined ? undefined : { from, to }
  const picked = dated && quarterIn(dated, today)
  // The buttons are those of its year. For all time it is the year of the usual quarter.
  const last = to ?? usualPeriod(today).to
  const shown = quarterOf(last < today ? last : today)

  const narrowed = dated !== undefined && isNarrowed(dated, today)
  const [narrowing, setNarrowing] = useState(narrowed)
  const [wasNarrowed, setWasNarrowed] = useState(narrowed)
  if (narrowed !== wasNarrowed) {
    setWasNarrowed(narrowed)
    setNarrowing(narrowed)
  }

  const oldestDay = oldest?.created_at && todayIn(timezone, new Date(oldest.created_at))
  const yearsNextTo = (quarter: Quarter) => yearsToPick(oldestDay, datesOf(quarter).from, today)
  const years = yearsNextTo(shown)

  // Only phones can have opened it. There the answer is below, and what was clicked goes.
  const close = () => {
    if (!open) return
    toggle.current?.focus()
    setOpen(false)
  }

  const pickYear = (year: number) => {
    const next = quarterInYear(year, shown.number, today)
    setNarrowing(false)
    onPick(datesOf(next))
    // Then the year is only a word, and the field with the focus is gone.
    if (yearsNextTo(next).length === 1) quarters.current?.querySelector('button')?.focus()
  }

  return (
    <>
      <div className="md:hidden">
        <Button
          ref={toggle}
          variant="secondary"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setOpen(!open)
          }}
        >
          <span className="sr-only">{t('period.label')}:</span> {periodName(period, today)}
          <Arrow up={open} />
        </Button>
      </div>
      <div
        id={id}
        role="group"
        aria-label={t('period.label')}
        className={`${open ? 'flex' : 'hidden md:flex'} flex-col gap-3 ${openedClass}`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          {years.length === 1 ? (
            <p className="flex min-h-10 items-center tabular-nums max-md:min-h-11">{years[0]}</p>
          ) : (
            <div className="w-24">
              <select
                aria-label={t('period.year')}
                className={controlClass}
                value={shown.year}
                onChange={({ target }) => {
                  pickYear(Number(target.value))
                }}
              >
                {years.map((year) => (
                  <option key={year}>{year}</option>
                ))}
              </select>
            </div>
          )}
          <div ref={quarters} className={`${segmentsClass} bg-latar`}>
            {quarterNumbers
              .map((number) => ({ year: shown.year, number }))
              .filter((quarter) => hasBegun(quarter, today))
              .map((quarter) => {
                const on = picked !== undefined && isSameQuarter(quarter, picked)
                return (
                  <button
                    key={quarter.number}
                    type="button"
                    aria-pressed={on}
                    className={segmentClass(on)}
                    onClick={() => {
                      setNarrowing(false)
                      onPick(datesOf(quarter))
                      close()
                    }}
                  >
                    {t('period.quarterShort', { number: quarter.number })}
                  </button>
                )
              })}
            {onAllTime !== undefined && (
              <button
                type="button"
                aria-pressed={from === undefined && to === undefined}
                className={segmentClass(from === undefined && to === undefined)}
                onClick={() => {
                  onAllTime()
                  close()
                }}
              >
                {t('period.all')}
              </button>
            )}
          </div>
          {/* Dates across quarters are in none that could be narrowed. */}
          {picked !== undefined && (
            <Button
              ref={narrow}
              variant="secondary"
              aria-expanded={narrowing}
              aria-controls={`${id}-dates`}
              onClick={() => {
                setNarrowing(!narrowing)
              }}
            >
              {t('period.narrow')}
            </Button>
          )}
        </div>
        {dated !== undefined && picked !== undefined && narrowing && (
          <NarrowForm
            id={`${id}-dates`}
            period={dated}
            within={untilToday(datesOf(picked), today)}
            onApply={(days) => {
              // With all days of the quarter the form goes, and its button with it.
              if (!isNarrowed(days, today)) narrow.current?.focus()
              onPick(days)
              close()
            }}
          />
        )}
      </div>
      <p
        role="status"
        // On phones the button has the dates when they are not a whole quarter.
        className={`flex min-h-10 items-center max-md:min-h-11 ${wholeQuarterIn(period, today) === undefined ? 'max-md:sr-only' : ''}`}
      >
        {(from !== undefined || to !== undefined) && daysText(period)}
      </p>
    </>
  )
}
