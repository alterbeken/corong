import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { useCanEdit } from '../../app/useMe'
import { Button } from '../../components/Button'
import { DateField } from '../../components/DateField'
import { FilterPanel } from '../../components/FilterPanel'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { ReferenceFilters } from '../reference/ReferenceFilters'
import {
  filterNames,
  maxSearch,
  minSearch,
  readFilters,
  withFilter,
  type LeadFilters,
} from './filters'
import { stages } from './stages'

export function LeadFilterBar({ api }: { api: Api }) {
  const canEdit = useCanEdit()
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const [searchError, setSearchError] = useState<string>()

  // The field keeps what is being typed, but follows the address when that
  // changes, for example with the back button.
  const search = useRef<HTMLInputElement>(null)
  const { q = '' } = filters
  useEffect(() => {
    if (search.current !== null) search.current.value = q
  }, [q])

  const set = (name: keyof LeadFilters, value: string) => {
    setParams((current) => withFilter(current, name, value), { replace: true })
  }
  const active = Object.keys(filters).length
  const backwards = filters.from !== undefined && (params.get('to') ?? filters.from) < filters.from

  // What is wrong with one of them has to be seen.
  const [open, setOpen] = useState(backwards)

  return (
    <form
      role="search"
      aria-label={t('filter.label')}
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
    >
      <FilterPanel
        active={active}
        open={open}
        onToggle={() => {
          setOpen(!open)
        }}
      >
        <div className="grid grid-cols-2 items-start gap-x-4 gap-y-3 md:grid-cols-3 xl:grid-cols-5">
          <SelectField
            label={t('filter.stage')}
            placeholder={t('filter.allStages')}
            options={stages.map((stage) => ({ value: stage, label: t(`stage.${stage}`) }))}
            value={filters.stage ?? ''}
            onChange={(event) => {
              set('stage', event.target.value)
            }}
          />
          <ReferenceFilters
            api={api}
            sourceId={filters.source_id}
            partnerId={filters.partner_id}
            onChange={set}
          />
          <DateField
            label={t('filter.from')}
            value={filters.from ?? ''}
            onChange={(day) => {
              set('from', day)
            }}
          />
          <DateField
            label={t('filter.to')}
            value={filters.to ?? (backwards ? (params.get('to') ?? '') : '')}
            error={backwards ? t('filter.toBeforeFrom') : undefined}
            onChange={(day) => {
              set('to', day)
            }}
          />
        </div>
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div className="w-full max-w-sm">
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
          <div className="flex flex-wrap gap-3 sm:pt-6.5">
            <Button type="submit" variant="secondary">
              {t('filter.apply')}
            </Button>
            {active > 0 && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchError(undefined)
                  // This button is about to disappear.
                  if (search.current !== null) {
                    search.current.value = ''
                    search.current.focus()
                  }
                  setParams(
                    (current) =>
                      filterNames.reduce((next, name) => withFilter(next, name, ''), current),
                    { replace: true },
                  )
                }}
              >
                {t('filter.clear')}
              </Button>
            )}
          </div>
        </div>
      </FilterPanel>
    </form>
  )
}
