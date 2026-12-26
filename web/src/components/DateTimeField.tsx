import { useState, type ComponentProps } from 'react'

import { wallTimeIn } from '../lib/calendar'
import { TextField } from './TextField'

interface DateTimeFieldProps extends Omit<
  ComponentProps<typeof TextField>,
  'type' | 'max' | 'onFocus'
> {
  timeZone: string
}

// When something happened, so not later than now. The value is what a clock in
// timeZone shows, YYYY-MM-DDTHH:mm, whatever timezone the browser is in.
export function DateTimeField({ timeZone, ...props }: DateTimeFieldProps) {
  const [now, setNow] = useState(() => wallTimeIn(timeZone))

  return (
    <TextField
      {...props}
      type="datetime-local"
      max={now}
      onFocus={() => {
        // The page may have been open since yesterday.
        setNow(wallTimeIn(timeZone))
      }}
    />
  )
}
