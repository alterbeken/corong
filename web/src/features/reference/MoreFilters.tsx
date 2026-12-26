import { useId, useState, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { besideFieldClass, openedClass } from '../../components/filterBarClass'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { ReferenceFilters } from './ReferenceFilters'

interface MoreFiltersProps {
  api: Api
  sourceId: string | undefined
  partnerId: string | undefined
  // Where nothing else on the page names what is picked, it is not folded away.
  startOpen?: boolean
  // Whether it stands in a row of fields with labels.
  besideFields?: boolean
  onChange: (name: 'source_id' | 'partner_id', id: string) => void
  // What stands next to the button.
  children?: ReactNode
}

export function MoreFilters({
  startOpen = false,
  besideFields = false,
  children,
  ...filters
}: MoreFiltersProps) {
  const active = [filters.sourceId, filters.partnerId].filter((id) => id !== undefined).length
  const [open, setOpen] = useState(startOpen && active > 0)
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
      {children}
      <div
        id={id}
        className={`${open ? 'grid' : 'hidden'} w-full grid-cols-2 items-start gap-x-4 md:max-w-md ${openedClass}`}
      >
        <ReferenceFilters {...filters} />
      </div>
    </>
  )
}
