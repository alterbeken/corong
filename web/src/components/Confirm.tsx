import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button } from './Button'

interface ConfirmProps {
  question: string
  // What it does, and whether it can be undone.
  children?: ReactNode
  action: string
  cancel: string
  tone?: 'normal' | 'danger'
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

// Asks before something with consequences, right where it was started. It takes the
// focus when it appears and gives it back to the button that opened it, so that button
// has to stay on the page.
export function Confirm({
  question,
  children,
  action,
  cancel,
  tone = 'normal',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmProps) {
  const questionId = useId()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement
    box.current?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return (
    <div
      ref={box}
      role="group"
      aria-labelledby={questionId}
      tabIndex={-1}
      className="flex max-w-prose flex-col gap-3 rounded-unsur bg-catatan p-4 sm:px-5"
    >
      <p id={questionId} className="font-semibold wrap-anywhere">
        {question}
      </p>
      {children}
      <div className="flex flex-wrap gap-3">
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
          {action}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          {cancel}
        </Button>
      </div>
    </div>
  )
}
