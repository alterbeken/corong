import { useEffect, useRef, useState } from 'react'

import { useCanEdit, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { filterBarClass } from '../../components/filterBarClass'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { focusPeriod } from '../period/focusPeriod'
import { PeriodPicker } from '../period/PeriodPicker'
import { UnusableDates } from '../period/UnusableDates'
import { MoreFilters } from '../reference/MoreFilters'
import { withPeriod } from '../reports/filters'
import { ActiveFilters } from './ActiveFilters'
import {
  hasUnusableDates,
  isFiltered,
  maxSearch,
  minSearch,
  readFilters,
  withAllTime,
  withFilter,
  withoutFilters,
} from './filters'
import { stages } from './stages'
import type { ChangeParams } from './useListParams'

interface LeadFilterBarProps {
  api: Api
  params: URLSearchParams
  change: ChangeParams
}

export function LeadFilterBar({ api, params, change }: LeadFilterBarProps) {
  const canEdit = useCanEdit()
  const today = todayIn(useMe().organization.timezone)
  const filters = readFilters(params, today)
  const { q = '', from, to } = filters
  const [searchError, setSearchError] = useState<string>()

  // The field keeps what is being typed, but follows the address when that
  // changes, for example with the back button.
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (search.current !== null) search.current.value = q
  }, [q])

  const set = (name: string, value: string) => {
    change((current) => withFilter(current, name, value))
  }

  // The button that was clicked is about to disappear, and with the last filter its group.
  const active = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const drop = (next: (current: URLSearchParams) => URLSearchParams) => {
    setSearchError(undefined)
    if (isFiltered(change(next), today)) active.current?.focus()
    else focusPeriod(bar.current)
  }

  return (
    <div className="flex flex-col gap-3">
      <div ref={bar} role="search" aria-label={t('filter.label')} className={filterBarClass}>
        <PeriodPicker
          api={api}
          period={{ from, to }}
          today={today}
          onPick={(picked) => {
            change((current) => withPeriod(current, picked))
          }}
          onAllTime={() => {
            change(withAllTime)
          }}
        />
        <div className="flex w-full flex-wrap items-start gap-x-3 gap-y-3 md:gap-x-6">
          <div className="w-full sm:w-44">
            <SelectField
              label={t('filter.stage')}
              placeholder={t('filter.allStages')}
              options={stages.map((stage) => ({ value: stage, label: t(`stage.${stage}`) }))}
              value={filters.stage ?? ''}
              onChange={(event) => {
                set('stage', event.target.value)
              }}
            />
          </div>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const entry = new FormData(event.currentTarget).get('q')
              const text = typeof entry === 'string' ? entry.trim() : ''
              let problem: string | undefined
              if (text !== '' && text.length < minSearch) problem = t('filter.searchShort')
              if (text.length > maxSearch) problem = t('filter.searchLong')
              setSearchError(problem)
              if (problem !== undefined) search.current?.focus()
              else set('q', text)
            }}
            className="flex w-full max-w-sm items-start gap-x-3 sm:w-auto sm:max-md:min-w-0 sm:max-md:flex-1"
          >
            <div className="min-w-0 grow">
              <TextField
                ref={search}
                label={t('filter.search')}
                hint={t(canEdit ? 'filter.searchHint' : 'filter.searchHintViewer')}
                error={searchError}
                type="search"
                name="q"
                autoComplete="off"
                defaultValue={q}
              />
            </div>
            <div className="pt-6.75">
              <Button type="submit" variant="secondary">
                {t('filter.apply')}
              </Button>
            </div>
          </form>
          <MoreFilters
            api={api}
            sourceId={filters.source_id}
            partnerId={filters.partner_id}
            besideFields
            onChange={set}
          />
        </div>
      </div>
      {hasUnusableDates(params, today) && <UnusableDates reason="allTime" today={today} />}
      {isFiltered(params, today) && (
        <ActiveFilters
          ref={active}
          api={api}
          filters={filters}
          onRemove={(name) => {
            drop((current) => withFilter(current, name, ''))
          }}
          onClear={() => {
            drop(withoutFilters)
          }}
        />
      )}
    </div>
  )
}
