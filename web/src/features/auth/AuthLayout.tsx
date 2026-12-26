import { useEffect, useRef, type ReactNode } from 'react'

import { Card } from '../../components/Card'
import { Logo } from '../../components/Logo'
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
    <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-2 lg:gap-12 lg:py-16">
      <header className="flex flex-col gap-3 lg:pt-5">
        <div className="flex items-center gap-3">
          <Logo />
          <p className="text-judul">{t('app.name')}</p>
        </div>
        <p className="max-w-md text-sekunder">{t('app.purpose')}</p>
      </header>
      <main>
        <Card as="div">
          <h1 ref={heading} tabIndex={-1} className="text-judul">
            {title}
          </h1>
          {children}
        </Card>
      </main>
    </div>
  )
}
