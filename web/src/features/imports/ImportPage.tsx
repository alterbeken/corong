import { useQuery } from '@tanstack/react-query'
import { useLocation, useParams } from 'react-router'

import { useCanEdit, useMe } from '../../app/useMe'
import { ButtonLink } from '../../components/ButtonLink'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { ApiError } from '../../lib/api/errors'
import { formatDateTime } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { DeleteImported } from './DeleteImported'
import { ImportResult } from './ImportResult'
import { importQuery, type Notices } from './queries'

export function ImportPage({ api }: { api: Api }) {
  const { importId = '' } = useParams()
  // Only right after the import, from the page that ran it.
  const { state } = useLocation() as { state: { names?: Notices } | null }
  const { organization } = useMe()
  const canEdit = useCanEdit()
  const query = useQuery({ ...importQuery(api, importId), enabled: canEdit })
  // 400 is an address that holds no ID at all.
  const gone =
    query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400)
  const done = query.data === undefined ? 'import.result' : 'import.done'
  const title = t(gone ? 'import.notFound' : done)
  usePageTitle(title)

  const { ok_rows: added = 0, leads_left: left = added } = query.data ?? {}

  let content
  if (!canEdit) {
    content = <Notice>{t('import.forbidden')}</Notice>
  } else if (gone) {
    content = (
      <Card as="div">
        <EmptyState title={t('import.notFound')}>
          <p>{t('import.notFoundAdvice')}</p>
        </EmptyState>
      </Card>
    )
  } else if (query.data === undefined) {
    content = (
      <Card as="div">
        <QueryFallback query={query} loading={t('import.loading')} />
      </Card>
    )
  } else {
    const { filename, created_at: time } = query.data
    content = (
      <>
        <p className="wrap-anywhere">
          {time === undefined
            ? filename
            : t('import.when', {
                file: filename,
                time: formatDateTime(time, organization.timezone),
              })}
        </p>
        <ImportResult job={query.data} names={state?.names} />
        <div className="flex flex-wrap gap-3">
          {left > 0 ? (
            <ButtonLink to={`/prospek?import_id=${importId}`}>
              {t('import.openImported')}
            </ButtonLink>
          ) : (
            <ButtonLink to="/prospek">{t('import.openLeads')}</ButtonLink>
          )}
          <ButtonLink variant="secondary" to="/prospek/impor">
            {t('import.another')}
          </ButtonLink>
        </div>
        {added > 0 && query.data.leads_left !== undefined && (
          <DeleteImported api={api} job={query.data} refresh={() => query.refetch()} />
        )}
      </>
    )
  }

  return (
    <>
      <PageHeader title={title} />
      {content}
      {query.data === undefined && (
        <p className="flex flex-wrap gap-x-6 gap-y-2">
          <TextLink to="/prospek">{t('import.openLeads')}</TextLink>
          {canEdit && <TextLink to="/prospek/impor">{t('import.another')}</TextLink>}
        </p>
      )}
    </>
  )
}
