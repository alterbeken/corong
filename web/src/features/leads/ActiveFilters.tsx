import { useQuery } from '@tanstack/react-query'
import type { Ref } from 'react'

import { useCanEdit } from '../../app/useMe'
import { Button } from '../../components/Button'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { importQuery } from '../imports/queries'
import { partnersQuery, sourcesQuery } from '../reference/queries'
import type { LeadFilters } from './filters'
import { reasonName } from './lostReasons'

interface ActiveFiltersProps {
  api: Api
  filters: LeadFilters
  onRemove: (name: keyof LeadFilters) => void
  onClear: () => void
  // Takes the focus while something of it is left.
  ref: Ref<HTMLDivElement>
}

function nameIn(
  { data, isPending }: { data: { id: string; name: string }[] | undefined; isPending: boolean },
  id: string,
): string {
  const name = data?.find((item) => item.id === id)?.name
  return name ?? (isPending ? '…' : t('filter.isUnknown'))
}

function Cross() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
      <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

// Why the list or a report is about so few leads, also when the filters came along from another
// page or are folded away. Each of them goes with one click. The period has none, because the
// control for it always shows it.
export function ActiveFilters({ api, filters, onRemove, onClear, ref }: ActiveFiltersProps) {
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))
  const { stage, source_id: sourceId, partner_id: partnerId, import_id: importId, q } = filters
  const { lost_reason: reason, over_30: older } = filters
  // Viewers may see the leads of an import, but not the import.
  const canEdit = useCanEdit()
  const file = useQuery({
    ...importQuery(api, importId ?? ''),
    enabled: canEdit && importId !== undefined,
  })

  const chips: { name: keyof LeadFilters; text: string }[] = []
  if (stage !== undefined) {
    chips.push({ name: 'stage', text: t('filter.isStage', { stage: t(`stage.${stage}`) }) })
  }
  if (reason !== undefined) {
    const text = reason === 'none' ? t('leads.unknown') : reasonName(reason)
    chips.push({ name: 'lost_reason', text: t('filter.isReason', { reason: text }) })
  }
  if (older !== undefined) {
    chips.push({
      name: 'over_30',
      text: t(older === 'new' ? 'filter.isNewOver30' : 'filter.isQuietOver30'),
    })
  }
  if (sourceId !== undefined) {
    const name = nameIn(sources, sourceId)
    chips.push({ name: 'source_id', text: t('filter.isSource', { name }) })
  }
  if (partnerId !== undefined) {
    const name = nameIn(partners, partnerId)
    chips.push({ name: 'partner_id', text: t('filter.isPartner', { name }) })
  }
  if (importId !== undefined) {
    const name = file.data?.filename ?? (file.isLoading ? '…' : undefined)
    chips.push({
      name: 'import_id',
      text: name === undefined ? t('filter.isSomeImport') : t('filter.isImport', { name }),
    })
  }
  if (q !== undefined) chips.push({ name: 'q', text: t('filter.isSearch', { text: q }) })

  return (
    <div
      ref={ref}
      role="group"
      aria-label={t('filter.active')}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-2"
    >
      {chips.map(({ name, text }) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            onRemove(name)
          }}
          className="inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-unsur border border-garis bg-kartu px-3 py-1.5 text-left transition-colors hover:border-tepi max-md:min-h-11"
        >
          <span className="sr-only">{t('filter.remove')}</span>{' '}
          <span className="min-w-0 wrap-anywhere">{text}</span>
          <Cross />
        </button>
      ))}
      <Button variant="secondary" onClick={onClear}>
        {t('filter.clear')}
      </Button>
    </div>
  )
}
