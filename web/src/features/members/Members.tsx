import { queryOptions, useQuery } from '@tanstack/react-query'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import type { components } from '../../lib/api/schema.gen'
import { formatDate } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'

type Member = components['schemas']['Member']

const membersQuery = (api: Api) =>
  queryOptions({
    queryKey: ['members'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/org/members', { signal })).items,
  })

const columns = (timeZone: string): Column<Member>[] => [
  { header: t('members.name'), cell: ({ user }) => user.display_name },
  {
    header: t('field.email'),
    cell: ({ user }) => <span className="min-w-0 wrap-anywhere">{user.email}</span>,
  },
  { header: t('members.role'), cell: ({ role }) => t(`role.${role}`) },
  {
    header: t('members.joined'),
    numeric: true,
    cell: ({ joined_at: joinedAt }) => formatDate(joinedAt, timeZone),
  },
]

export function Members({ api }: { api: Api }) {
  usePageTitle(t('members.title'))
  const { organization } = useMe()
  const { data, error, errorUpdateCount, isFetching, refetch } = useQuery(membersQuery(api))
  const forbidden = error instanceof ApiError && error.status === 403

  let content
  // First, because the query keeps the old list when a later request is refused.
  if (forbidden) {
    content = <Notice>{t('members.forbidden')}</Notice>
  } else if (data !== undefined) {
    content = (
      <Table
        caption={t('members.caption')}
        columns={columns(organization.timezone)}
        rows={data}
        rowKey={({ user }) => user.id}
      />
    )
  } else if (errorUpdateCount > 0) {
    // Stays while trying again, so the button keeps the keyboard focus.
    content = (
      <>
        {error !== null && <Notice tone="error">{failureMessage(error)}</Notice>}
        <div>
          <Button busy={isFetching} onClick={() => void refetch()}>
            {t('action.retry')}
          </Button>
        </div>
      </>
    )
  } else {
    content = <p role="status">{t('members.loading')}</p>
  }

  return (
    <>
      <h1 className="text-title font-semibold">{t('members.title')}</h1>
      {content}
    </>
  )
}
