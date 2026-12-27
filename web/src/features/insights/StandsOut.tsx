import { useEffect, useRef } from 'react'
import { NavigationType, useLocation, useNavigationType } from 'react-router'

import type { Insight } from './rules'
import { headline, numbers, places } from './texts'

// A difference that is worth a look, with both percentages. The overview links to it.
export function StandsOut({ insight }: { insight: Insight }) {
  const { id } = places[insight.about]
  const { hash, key } = useLocation()
  // With the back button the page is where it was left.
  const isBack = useNavigationType() === NavigationType.Pop && key !== 'default'
  const isAsked = hash === `#${id}` && !isBack
  const box = useRef<HTMLParagraphElement>(null)
  // The numbers can arrive after the page. Whoever has gone on by then stays there.
  useEffect(() => {
    const at = document.activeElement
    if (!isAsked || (at !== document.body && at?.tagName !== 'H1')) return
    box.current?.scrollIntoView()
    box.current?.focus({ preventScroll: true })
  }, [isAsked])

  return (
    <p
      ref={box}
      id={id}
      tabIndex={-1}
      // Leaves the period and the title in sight above it where there is room.
      className="scroll-mt-80 rounded-unsur bg-catatan px-4 py-3"
    >
      <strong>{headline(insight)}:</strong> {numbers(insight)}
    </p>
  )
}
