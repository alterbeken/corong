import { useEffect, useState } from 'react'

import { noticeAfterMs } from './patience'

// Whether something has been going on for longer than people expect.
export function useOverdue(waiting: boolean): boolean {
  const [overdue, setOverdue] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => {
      setOverdue(true)
    }, noticeAfterMs)
    return () => {
      clearTimeout(timer)
      setOverdue(false)
    }
  }, [waiting])
  return overdue
}
