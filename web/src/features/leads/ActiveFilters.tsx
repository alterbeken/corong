import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { Button } from '../../components/Button'
import type { Api } from '../../lib/api/client'
import { formatDay, formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { partnersQuery, sourcesQuery } from '../reference/queries'
import { filterNames, type LeadFilters } from './filters'

interface ActiveFiltersProps {
  api: Api
  filters: LeadFilters
  onRemove: (names: readonly (keyof LeadFilters)[]) => void
}

function nameIn(
  { data, isPending }: { data: { id: string; name: string }[] | undefined; isPending: boolean },
  id: string,
): string {
  const name = data?.find((item) => item.id === id)?.name
  return name ?? (isPending ? '…' : t('filter.isUnknown'))
}

function periodText({ from, to }: LeadFilters): string {
  if (from === undefined) return t('filter.isTo', { day: formatDay(to ?? '') })
  if (to === undefined) return t('filter.isFrom', { day: formatDay(from) })
  return t('filter.isBetween', { days: formatDays(from, to) })
}

function Cross() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
      <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

// Why the list is as short as it is, also when the filters came along from a report or
// are folded away on a phone. Each of them goes with one click.
export function ActiveFilters({ api, filters, onRemove }: ActiveFiltersProps) {
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))
  const group = useRef<HTMLDivElement>(null)
  const { stage, source_id: sourceId, partner_id: partnerId, from, to, q } = filters

  const chips: { names: (keyof LeadFilters)[]; text: string }[] = []
  if (stage !== undefined) {
    chips.push({ names: ['stage'], text: t('filter.isStage', { stage: t(`stage.${stage}`) }) })
  }
  if (sourceId !== undefined) {
    const name = nameIn(sources, sourceId)
    chips.push({ names: ['source_id'], text: t('filter.isSource', { name }) })
  }
  if (partnerId !== undefined) {
    const name = nameIn(partners, partnerId)
    chips.push({ names: ['partner_id'], text: t('filter.isPartner', { name }) })
  }
  if (from !== undefined || to !== undefined) {
    chips.push({ names: ['from', 'to'], text: periodText(filters) })
  }
  if (q !== undefined) chips.push({ names: ['q'], text: t('filter.isSearch', { text: q }) })
  if (chips.length === 0) return null

  return (
    <div
      ref={group}
      role="group"
      aria-label={t('filter.active')}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-2"
    >
      {chips.map(({ names, text }) => (
        <button
          key={names[0]}
          type="button"
          onClick={() => {
            // This button is about to disappear.
            if (chips.length > 1) group.current?.focus()
            onRemove(names)
          }}
          className="inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-unsur border border-garis bg-kartu px-3 py-1.5 text-left transition-colors hover:border-tepi max-md:min-h-11"
        >
          <span className="sr-only">{t('filter.remove')}</span>{' '}
          <span className="min-w-0 wrap-anywhere">{text}</span>
          <Cross />
        </button>
      ))}
      <Button
        variant="secondary"
        onClick={() => {
          onRemove(filterNames)
        }}
      >
        {t('filter.clear')}
      </Button>
    </div>
  )
}
