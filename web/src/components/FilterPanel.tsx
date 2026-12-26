import { useId, type ReactNode } from 'react'

import { t } from '../lib/i18n'
import { Button } from './Button'

interface FilterPanelProps {
  // How many filters are set. The button says so while they are folded away.
  active: number
  open: boolean
  onToggle: () => void
  children: ReactNode
}

// The filters of a page. Only phones fold them away behind a button, so that what they
// are about is on the first screen.
export function FilterPanel({ active, open, onToggle, children }: FilterPanelProps) {
  const fieldsId = useId()
  let toggle = t('filter.open')
  if (active > 0) toggle = t('filter.openActive', { count: active })
  if (open) toggle = t('filter.close')

  return (
    <>
      <div className="md:hidden">
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-controls={fieldsId}
          onClick={onToggle}
        >
          {toggle}
        </Button>
      </div>
      <div
        id={fieldsId}
        className={`${open ? 'flex max-md:mt-3' : 'hidden md:flex'} flex-col gap-4 rounded-kartu bg-kartu p-4 sm:px-6 sm:py-5`}
      >
        {children}
      </div>
    </>
  )
}
