import { useId, useState } from 'react'

import { Button } from '../../components/Button'
import { besideFieldClass, openedClass } from '../../components/filterBarClass'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { ReferenceFilters } from './ReferenceFilters'

interface MoreFiltersProps {
  api: Api
  sourceId: string | undefined
  partnerId: string | undefined
  // Whether it stands in a row of fields with labels.
  besideFields?: boolean
  onChange: (name: 'source_id' | 'partner_id', id: string) => void
}

export function MoreFilters({ besideFields = false, ...filters }: MoreFiltersProps) {
  const active = [filters.sourceId, filters.partnerId].filter((id) => id !== undefined).length
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      <div className={besideFields ? besideFieldClass : ''}>
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setOpen(!open)
          }}
        >
          {active === 0 ? t('filter.more') : t('filter.moreActive', { count: active })}
        </Button>
      </div>
      <div
        id={id}
        data-open={open || undefined}
        className={`${open ? 'grid' : 'hidden'} w-full items-start gap-x-4 gap-y-3 sm:grid-cols-2 md:max-w-md ${openedClass}`}
      >
        <ReferenceFilters {...filters} />
      </div>
    </>
  )
}
