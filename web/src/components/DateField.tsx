import { useState } from 'react'

import { isDay } from '../lib/calendar'
import type { FieldProps } from './Field'
import { TextField } from './TextField'

interface DateFieldProps extends FieldProps {
  // YYYY-MM-DD, or empty.
  value: string
  onChange: (value: string) => void
}

// While someone types the year 2026, the browser reports the years 2, 20 and
// 202 first. Those stay in the field and are not passed on. Whoever leaves the
// field there gets the last whole date back, because that one is still in use.
export function DateField({ value, onChange, ...props }: DateFieldProps) {
  const [draft, setDraft] = useState(value)
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setDraft(value)
  }

  return (
    <TextField
      {...props}
      type="date"
      value={draft}
      onChange={({ target }) => {
        setDraft(target.value)
        if (target.value === '' || isDay(target.value)) onChange(target.value)
      }}
      onBlur={() => {
        if (draft !== '' && !isDay(draft)) setDraft(value)
      }}
    />
  )
}
