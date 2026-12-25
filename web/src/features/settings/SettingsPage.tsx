import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

import { useMe } from '../../app/useMe'
import { Notice } from '../../components/Notice'
import { ApiError } from '../../lib/api/errors'
import { t, type MessageKey } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

const sections: { path: string; label: MessageKey }[] = [
  { path: '/pengaturan', label: 'settings.organization' },
  { path: '/pengaturan/anggota', label: 'members.title' },
  { path: '/pengaturan/api', label: 'apiKeys.title' },
  { path: '/pengaturan/aktivitas', label: 'activity.nav' },
]

interface SettingsPageProps {
  title: string
  // Errors of the queries on the page. A 403 means that the role has changed
  // since it was loaded.
  errors?: (Error | null)[]
  children: ReactNode
}

export function SettingsPage({ title, errors = [], children }: SettingsPageProps) {
  usePageTitle(title)
  const { role } = useMe()
  const forbidden =
    role === 'viewer' || errors.some((error) => error instanceof ApiError && error.status === 403)

  return (
    <>
      <h1 className="text-total font-bold">{title}</h1>
      {forbidden ? (
        <Notice>{t('settings.forbidden')}</Notice>
      ) : (
        <>
          <nav aria-label={t('settings.sections')} className="border-b border-karbon">
            <ul className="flex flex-wrap gap-x-5">
              {sections.map(({ path, label }) => (
                <li key={path}>
                  <NavLink
                    to={path}
                    end
                    className={({ isPending }) =>
                      `flex min-h-9 items-center border-b-2 hover:underline hover:underline-offset-2 aria-[current=page]:border-tinta aria-[current=page]:font-semibold max-md:min-h-11 ${isPending ? 'border-dashed border-karbon' : 'border-transparent'}`
                    }
                  >
                    {t(label)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          {children}
        </>
      )}
    </>
  )
}
