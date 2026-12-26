import { useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/Button'
import { t } from '../../lib/i18n'

export interface CountingNote {
  term: string
  about: string
}

interface CountingNotesProps {
  notes: CountingNote[]
  // What the stages mean, on the page that shows them.
  stages?: CountingNote[]
}

function NoteList({ notes }: { notes: CountingNote[] }) {
  return (
    <dl className="flex max-w-prose flex-col gap-3">
      {notes.map(({ term, about }) => (
        <div key={term}>
          <dt className="font-semibold">{term}</dt>
          <dd className="text-sekunder">{about}</dd>
        </div>
      ))}
    </dl>
  )
}

// How the numbers of a report are counted, at its end and folded away. Whoever looks at the
// page every week knows it.
export function CountingNotes({ notes, stages }: CountingNotesProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  // The button is the last thing on the page, so what it opens is below the screen. Moves
  // no further than needed, and the focus stays on the button.
  useLayoutEffect(() => {
    if (open) box.current?.scrollIntoView({ block: 'nearest' })
  }, [open])

  return (
    <div ref={box} className="flex scroll-my-4 flex-col items-start gap-3">
      <Button
        variant="secondary"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open)
        }}
      >
        {t('notes.open')}
      </Button>
      <div
        id={id}
        className={`w-full gap-x-10 gap-y-6 rounded-kartu bg-kartu p-4 sm:px-6 sm:py-5 ${open ? 'grid lg:grid-cols-2' : 'hidden'}`}
      >
        {open && <NoteList notes={notes} />}
        {open && stages !== undefined && (
          <div className="flex flex-col gap-3">
            <h2 className="text-title">{t('notes.stages')}</h2>
            <NoteList notes={stages} />
          </div>
        )}
      </div>
    </div>
  )
}
