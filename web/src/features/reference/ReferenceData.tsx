import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { useCanEdit } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { PartnerForm } from './PartnerForm'
import { partnersQuery, sourcesQuery, type Partner, type Source } from './queries'
import { sourceColors } from './sourceColors'
import { SourceForm } from './SourceForm'
import { SourceName } from './SourceName'

interface FormSlot<Row> {
  // Undefined while adding.
  row: Row | undefined
  onSaved: (row: Row) => Promise<void>
  onCancel: () => void
}

interface SectionProps<Row> {
  title: string
  caption: string
  empty: { title: string; advice: string }
  columns: Column<Row>[]
  rows: Row[]
  queryKey: QueryKey
  form: (slot: FormSlot<Row>) => ReactNode
}

// A list with one form below it. The form adds, or changes the row whose button
// was pressed.
function ReferenceSection<Row extends { id: string; name: string }>({
  title,
  caption,
  empty,
  columns,
  rows,
  queryKey,
  form,
}: SectionProps<Row>) {
  const queryClient = useQueryClient()
  const canEdit = useCanEdit()
  const [editing, setEditing] = useState<Row>()
  const [saved, setSaved] = useState<string>()

  // The form is below the list, so the focus goes there with a row, and back to
  // the row's button afterwards.
  const opener = useRef<HTMLButtonElement>(null)
  const formBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (editing === undefined) return
    const button = opener.current
    formBox.current?.querySelector('input')?.focus()
    return () => {
      button?.focus()
    }
  }, [editing])

  const edit: Column<Row> = {
    header: t('reference.actions'),
    cell: (row) => (
      <Button
        variant="secondary"
        aria-label={`${t('action.edit')} ${row.name}`}
        onClick={(event) => {
          opener.current = event.currentTarget
          setSaved(undefined)
          setEditing(row)
        }}
      >
        {t('action.edit')}
      </Button>
    ),
  }

  return (
    <Card>
      <h2 className="text-title">{title}</h2>
      {rows.length === 0 ? (
        <EmptyState title={empty.title}>
          <p>{canEdit ? empty.advice : t('reference.onlyAdmins')}</p>
        </EmptyState>
      ) : (
        <div className="max-w-3xl">
          <Table
            caption={caption}
            columns={canEdit ? [...columns, edit] : columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        </div>
      )}
      {saved !== undefined && <Notice>{t('reference.saved', { name: saved })}</Notice>}
      {canEdit && (
        // The key gives every row a form of its own, with its own values.
        <div key={editing?.id ?? 'new'} ref={formBox}>
          {form({
            row: editing,
            onSaved: async (row) => {
              await queryClient.invalidateQueries({ queryKey })
              // Lists and details of leads show the names.
              void queryClient.invalidateQueries({ queryKey: ['leads'] })
              setSaved(row.name)
              setEditing(undefined)
            },
            onCancel: () => {
              setEditing(undefined)
            },
          })}
        </div>
      )}
    </Card>
  )
}

const sourceColumns = (sources: Source[]): Column<Source>[] => {
  const colors = sourceColors(sources)
  return [
    {
      header: t('reference.name'),
      cell: ({ id, name }) => <SourceName name={name} color={colors.get(id)} />,
    },
    { header: t('sources.kind'), cell: ({ kind }) => t(`kind.${kind}`) },
  ]
}

const partnerColumns: Column<Partner>[] = [
  {
    header: t('reference.name'),
    cell: ({ name }) => <span className="wrap-anywhere">{name}</span>,
  },
  {
    header: t('partners.status'),
    cell: ({ active }) => t(active ? 'partners.active' : 'partners.inactive'),
  },
]

export function ReferenceData({ api }: { api: Api }) {
  usePageTitle(t('reference.title'))
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))
  const loading = t('reference.loading')

  return (
    <>
      <PageHeader title={t('reference.title')} about={t('reference.intro')} />
      {sources.data === undefined || partners.data === undefined ? (
        <Card as="div">
          <QueryFallback
            query={sources.data === undefined ? sources : partners}
            loading={loading}
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4.5 xl:grid-cols-2">
          <ReferenceSection
            title={t('sources.title')}
            caption={t('sources.caption')}
            empty={{ title: t('sources.empty'), advice: t('sources.emptyAdvice') }}
            columns={sourceColumns(sources.data)}
            rows={sources.data}
            queryKey={sourcesQuery(api).queryKey}
            form={({ row, ...slot }) => <SourceForm api={api} source={row} {...slot} />}
          />
          <ReferenceSection
            title={t('partners.title')}
            caption={t('partners.caption')}
            empty={{ title: t('partners.empty'), advice: t('partners.emptyAdvice') }}
            columns={partnerColumns}
            rows={partners.data}
            queryKey={partnersQuery(api).queryKey}
            form={({ row, ...slot }) => <PartnerForm api={api} partner={row} {...slot} />}
          />
        </div>
      )}
    </>
  )
}
