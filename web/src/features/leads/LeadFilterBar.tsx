import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { useCanEdit } from '../../app/useMe'
import { Button } from '../../components/Button'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { partnersQuery, sourcesQuery } from '../reference/queries'
import { filterNames, minSearch, readFilters, withFilter, type LeadFilters } from './filters'
import { stages } from './stages'

const options = (items: { id: string; name: string }[] = []) =>
  items.map(({ id, name }) => ({ value: id, label: name }))

const optionsState = ({ isPending, isError }: { isPending: boolean; isError: boolean }) => ({
  hint: isPending ? t('filter.optionsLoading') : undefined,
  error: isError ? t('filter.optionsFailed') : undefined,
})

export function LeadFilterBar({ api }: { api: Api }) {
  const canEdit = useCanEdit()
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))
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
  const active = Object.keys(filters).length > 0
  const backwards = filters.from !== undefined && (params.get('to') ?? filters.from) < filters.from

  return (
    <form
      role="search"
      aria-label={t('filter.label')}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        const entry = new FormData(event.currentTarget).get('q')
        const text = typeof entry === 'string' ? entry.trim() : ''
        const short = text !== '' && text.length < minSearch
        setSearchError(short ? t('filter.searchShort') : undefined)
        if (short) search.current?.focus()
        else set('q', text)
      }}
      className="flex flex-col gap-4 border-y border-karbon py-4"
    >
      <div className="grid grid-cols-2 items-start gap-x-4 gap-y-3 md:grid-cols-3 xl:grid-cols-5">
        <SelectField
          label={t('leads.stage')}
          placeholder={t('filter.allStages')}
          options={stages.map((stage) => ({ value: stage, label: t(`stage.${stage}`) }))}
          value={filters.stage ?? ''}
          onChange={(event) => {
            set('stage', event.target.value)
          }}
        />
        <SelectField
          label={t('leads.source')}
          placeholder={t('filter.allSources')}
          options={options(sources.data)}
          {...optionsState(sources)}
          value={filters.source_id ?? ''}
          onChange={(event) => {
            set('source_id', event.target.value)
          }}
        />
        <SelectField
          label={t('leads.partner')}
          placeholder={t('filter.allPartners')}
          options={options(partners.data)}
          {...optionsState(partners)}
          value={filters.partner_id ?? ''}
          onChange={(event) => {
            set('partner_id', event.target.value)
          }}
        />
        <TextField
          label={t('filter.from')}
          type="date"
          value={filters.from ?? ''}
          onChange={(event) => {
            set('from', event.target.value)
          }}
        />
        <TextField
          label={t('filter.to')}
          type="date"
          value={filters.to ?? (backwards ? (params.get('to') ?? '') : '')}
          error={backwards ? t('filter.toBeforeFrom') : undefined}
          onChange={(event) => {
            set('to', event.target.value)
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
          {active && (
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
    </form>
  )
}
