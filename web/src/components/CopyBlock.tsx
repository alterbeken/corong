import { useId, useState } from 'react'

import { t } from '../lib/i18n'
import { Button } from './Button'
import { Notice } from './Notice'

interface CopyBlockProps {
  label: string
  text: string
}

// Text for somewhere else, such as a key or a command, exactly as it has to be
// pasted.
export function CopyBlock({ label, text }: CopyBlockProps) {
  const id = useId()
  // Remembers what was copied, so a new text is not called copied.
  const [copied, setCopied] = useState<string>()
  const [failed, setFailed] = useState(false)

  async function copy() {
    try {
      // Browsers only have a clipboard on https and localhost.
      await navigator.clipboard.writeText(text)
      setCopied(text)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return (
    <div className="flex min-w-0 max-w-3xl flex-col items-start gap-2">
      <p id={id} className="font-semibold">
        {label}
      </p>
      <pre className="rounded-nota w-full border border-karbon px-2.5 py-1.5 font-mono text-label wrap-anywhere whitespace-pre-wrap">
        {text}
      </pre>
      <Button variant="secondary" aria-describedby={id} onClick={() => void copy()}>
        {t('action.copy')}
      </Button>
      <p role="status" className="text-label text-karbon empty:hidden">
        {copied === text && !failed ? t('action.copied') : ''}
      </p>
      {failed && <Notice tone="error">{t('copy.failed')}</Notice>}
    </div>
  )
}
