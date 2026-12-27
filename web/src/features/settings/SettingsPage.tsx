import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

import { useMe } from '../../app/useMe'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { segmentClass, segmentsClass } from '../../components/segmentClass'
import { ApiError } from '../../lib/api/errors'
import { t, type MessageKey } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

const sections: { path: string; label: MessageKey }[] = [
  { path: '/pengaturan', label: 'settings.organization' },
  { path: '/pengaturan/anggota', label: 'members.title' },
  { path: '/pengaturan/sumber', label: 'reference.title' },
  { path: '/pengaturan/api', label: 'apiKeys.title' },
  { path: '/pengaturan/aktivitas', label: 'activity.nav' },
]

interface SettingsPageProps {
  title: string
  // The one sentence of the page.
  about?: string
  // Viewers may read it, without the other sections.
  forViewers?: boolean
  // Errors of the queries on the page. A 403 means that the role has changed
  // since it was loaded.
  errors?: (Error | null)[]
  children: ReactNode
}

export function SettingsPage({
  title,
  about,
  forViewers = false,
  errors = [],
  children,
}: SettingsPageProps) {
  usePageTitle(title)
  const { role } = useMe()
  const viewer = role === 'viewer'
  const forbidden =
    (viewer && !forViewers) ||
    errors.some((error) => error instanceof ApiError && error.status === 403)

  return (
    <>
      <PageHeader title={title} />
      {forbidden ? (
        <Notice>{t('settings.forbidden')}</Notice>
      ) : (
        <>
          {!viewer && (
            <nav aria-label={t('settings.sections')}>
              <ul className={`${segmentsClass} bg-kartu`}>
                {sections.map(({ path, label }) => (
                  <li key={path}>
                    <NavLink
                      to={path}
                      end
                      className={({ isActive, isPending }) =>
                        `${segmentClass(isActive)} border border-dashed ${isPending ? 'border-tepi' : 'border-transparent'}`
                      }
                    >
                      {t(label)}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {about !== undefined && <p className="max-w-prose">{about}</p>}
          {children}
        </>
      )}
    </>
  )
}
