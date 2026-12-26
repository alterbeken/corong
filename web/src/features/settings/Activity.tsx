import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatDateTime, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { describeEntry } from './describeEntry'
import { auditQuery, type AuditEntry } from './queries'
import { SettingsPage } from './SettingsPage'

const columns = (timeZone: string): Column<AuditEntry>[] => [
  {
    header: t('activity.what'),
    long: true,
    cell: (entry) => <span className="wrap-anywhere">{describeEntry(entry, timeZone)}</span>,
  },
  {
    header: t('activity.who'),
    // Only a name longer than the column may break inside a word.
    cell: ({ actor }) => (
      <span className="max-sm:wrap-anywhere sm:block sm:max-w-60 sm:wrap-break-word">
        {actor.name}
      </span>
    ),
  },
  {
    header: t('activity.when'),
    numeric: true,
    cell: ({ created_at: createdAt }) => formatDateTime(createdAt, timeZone),
  },
]

export function Activity({ api }: { api: Api }) {
  const { organization, role } = useMe()
  const query = useInfiniteQuery({ ...auditQuery(api), enabled: role !== 'viewer' })
  const entries = query.data?.pages.flatMap((page) => page.items)
  const count = useRef<HTMLParagraphElement>(null)

  const showMore = async () => {
    const { hasNextPage, isError } = await query.fetchNextPage()
    // The button is gone after the last page.
    if (!hasNextPage && !isError) count.current?.focus()
  }

  let content
  if (entries === undefined) {
    content = <QueryFallback query={query} loading={t('activity.loading')} />
  } else if (entries.length === 0) {
    content = (
      <EmptyState title={t('activity.empty')}>
        <p>{t('activity.emptyAdvice')}</p>
      </EmptyState>
    )
  } else {
    content = (
      <>
        <Table
          caption={t('activity.caption')}
          columns={columns(organization.timezone)}
          rows={entries}
          rowKey={({ id }) => id}
        />
        <div className="flex flex-col items-start gap-3">
          <p ref={count} tabIndex={-1} role="status">
            {t(query.hasNextPage ? 'activity.shown' : 'activity.shownAll', {
              count: formatNumber(entries.length),
            })}
          </p>
          {query.isFetchNextPageError && (
            <Notice tone="error">{failureMessage(query.error)}</Notice>
          )}
          {query.hasNextPage && (
            <Button
              variant="secondary"
              busy={query.isFetchingNextPage}
              onClick={() => void showMore()}
            >
              {t(query.isFetchingNextPage ? 'leads.loadingMore' : 'leads.more')}
            </Button>
          )}
        </div>
      </>
    )
  }

  return (
    <SettingsPage title={t('activity.title')} errors={[query.error]}>
      <Card as="div">
        <p className="max-w-prose text-redup">{t('activity.intro')}</p>
        {content}
      </Card>
    </SettingsPage>
  )
}
