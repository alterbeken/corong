import { useEffect, useRef, type ReactNode } from 'react'

import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

interface AuthLayoutProps {
  title: string
  // For a page that takes the place of another one without a new address.
  focusTitle?: boolean
  children: ReactNode
}

export function AuthLayout({ title, focusTitle = false, children }: AuthLayoutProps) {
  usePageTitle(title)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusTitle) heading.current?.focus()
  }, [focusTitle])

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-2 lg:gap-12 lg:py-16">
      <header className="flex flex-col gap-2 border-b border-tinta pb-6 lg:border-b-0">
        <p className="text-total font-bold font-stretch-semi-expanded">{t('app.name')}</p>
        <p className="max-w-sm">{t('app.purpose')}</p>
      </header>
      <main className="flex flex-col gap-5 lg:border-l lg:border-tinta lg:pl-12">
        <h1 ref={heading} tabIndex={-1} className="text-total font-bold outline-none">
          {title}
        </h1>
        {children}
      </main>
    </div>
  )
}
