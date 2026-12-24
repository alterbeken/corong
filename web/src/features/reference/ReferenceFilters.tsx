import { useQuery } from '@tanstack/react-query'

import { SelectField } from '../../components/SelectField'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { partnersQuery, sourcesQuery } from './queries'

const options = (items: { id: string; name: string }[] = []) =>
  items.map(({ id, name }) => ({ value: id, label: name }))

const optionsState = ({ isPending, isError }: { isPending: boolean; isError: boolean }) => ({
  hint: isPending ? t('filter.optionsLoading') : undefined,
  error: isError ? t('filter.optionsFailed') : undefined,
})

interface ReferenceFiltersProps {
  api: Api
  sourceId: string | undefined
  partnerId: string | undefined
  // An empty ID stands for all of them.
  onChange: (name: 'source_id' | 'partner_id', id: string) => void
}

export function ReferenceFilters({ api, sourceId, partnerId, onChange }: ReferenceFiltersProps) {
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))

  return (
    <>
      <SelectField
        label={t('leads.source')}
        placeholder={t('filter.allSources')}
        options={options(sources.data)}
        {...optionsState(sources)}
        value={sourceId ?? ''}
        onChange={(event) => {
          onChange('source_id', event.target.value)
        }}
      />
      <SelectField
        label={t('leads.partner')}
        placeholder={t('filter.allPartners')}
        options={options(partners.data)}
        {...optionsState(partners)}
        value={partnerId ?? ''}
        onChange={(event) => {
          onChange('partner_id', event.target.value)
        }}
      />
    </>
  )
}
