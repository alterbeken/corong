import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { useCanEdit, useChangeHeaders, useLeadsPath, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { FileField } from '../../components/FileField'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { Table, type Column } from '../../components/Table'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { saveAs } from '../../lib/download'
import { formatNumber } from '../../lib/format'
import { t, type MessageKey } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { ImportResult } from './ImportResult'
import { fileProblem, missingNames } from './problems'
import { FileChangedError, importQuery, sendFile } from './queries'

// As in the API, see docs/adr/003-leads-and-ingestion.md.
const maxFileBytes = 4 * 1024 * 1024

interface FileColumn {
  name: string
  meaning: string
  example: string
  required?: boolean
}

const fileColumns: FileColumn[] = [
  {
    name: 'created_at',
    meaning: t('column.created_at'),
    example: '03/11/2026 19:42',
    required: true,
  },
  {
    name: 'contact_name',
    meaning: t('column.contact_name'),
    example: 'Rizal Hutagalung',
    required: true,
  },
  { name: 'source', meaning: t('column.source'), example: 'WhatsApp', required: true },
  { name: 'partner', meaning: t('column.partner'), example: 'Tukang Pak Darma' },
  { name: 'contact_phone', meaning: t('column.contact_phone'), example: '0812-3456-7890' },
  { name: 'value_idr', meaning: t('column.value_idr'), example: '11.830.000' },
  { name: 'external_id', meaning: t('column.external_id'), example: 'WEB-1047' },
  { name: 'contacted_at', meaning: t('column.contacted_at'), example: '03/11/2026 20:29' },
  {
    name: 'qualified_at, proposal_at, won_at, lost_at',
    meaning: t('column.later'),
    example: '11/11/2026 10:05',
  },
]

const guide: Column<FileColumn>[] = [
  {
    header: t('import.columnName'),
    cell: ({ name, required }) => (
      <span className="wrap-anywhere">
        {name}
        {required === true && ` (${t('import.required')})`}
      </span>
    ),
  },
  { header: t('import.columnMeaning'), long: true, cell: ({ meaning }) => meaning },
  { header: t('import.columnExample'), cell: ({ example }) => example },
]

function TemplateButton({ api }: { api: Api }) {
  const download = useMutation({
    mutationFn: async () =>
      unwrap(await api.GET('/api/v1/imports/template.csv', { parseAs: 'blob' })),
    onSuccess: (blob) => {
      saveAs(blob, 'prospek.csv')
    },
  })
  return (
    <div className="flex flex-col items-start gap-3">
      {download.error !== null && <Notice tone="error">{failureMessage(download.error)}</Notice>}
      <Button
        variant="secondary"
        busy={download.isPending}
        onClick={() => {
          download.mutate()
        }}
      >
        {t(download.isPending ? 'import.templateBusy' : 'import.template')}
      </Button>
    </div>
  )
}

// What is wrong with the file, or undefined if something else went wrong.
function refusedFile(error: Error | null): string | undefined {
  if (error instanceof FileChangedError) return t('file.changed')
  if (!(error instanceof ApiError)) return undefined
  return error.status === 413 ? t('file.too_large') : fileProblem(error.fields)
}

function ImportFailure({ error }: { error: Error }) {
  const earlier = error instanceof ApiError ? error.importedFile : undefined
  return (
    <Notice tone="error">
      {earlier === undefined ? (
        failureMessage(error)
      ) : (
        <>
          {t('import.repeated', { count: formatNumber(earlier.leads_left) })}{' '}
          <TextLink inline to={`/prospek?import_id=${earlier.import_id}`}>
            {t('import.repeatedLeads')}
          </TextLink>
        </>
      )}
    </Notice>
  )
}

function ImportForm({ api }: { api: Api }) {
  const headers = useChangeHeaders()
  const storesPhones = useMe().organization.store_contact_phones
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [file, setFile] = useState<File>()
  const [fileError, setFileError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)

  const check = useMutation({
    mutationFn: (chosen: File) => sendFile(api, { file: chosen, dryRun: true, headers }),
    onError: (error) => {
      if (refusedFile(error) !== undefined) input.current?.focus()
    },
  })
  const run = useMutation({
    mutationFn: (chosen: File) => sendFile(api, { file: chosen, dryRun: false, headers }),
    onSuccess: async (job) => {
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
      if (job.id === undefined) return
      queryClient.setQueryData(importQuery(api, job.id).queryKey, job)
      await navigate(`/prospek/impor/${job.id}`, { replace: true })
    },
  })

  const problem = refusedFile(check.error)
  const preview = check.data
  let nothingToImport: MessageKey = 'import.nothing'
  if (preview !== undefined) {
    const { sources, partners } = missingNames(preview)
    if (sources !== undefined || partners !== undefined) nothingToImport = 'import.nothingYet'
    if (preview.error_rows === 0) nothingToImport = 'import.allKnown'
  }

  return (
    <>
      <Card as="div">
        <TemplateButton api={api} />
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            // Choosing the same file again after it was changed is no change event.
            const file = input.current?.files?.[0]
            setFile(file)
            if (file === undefined || file.size > maxFileBytes) {
              setFileError(t(file === undefined ? 'file.required' : 'file.too_large'))
              input.current?.focus()
            } else {
              run.reset()
              check.mutate(file)
            }
          }}
          className="flex flex-col gap-4"
        >
          {check.error !== null && problem === undefined && <ImportFailure error={check.error} />}
          <FileField
            ref={input}
            label={t('import.file')}
            hint={t('import.fileHint')}
            error={fileError ?? problem}
            accept=".csv,text/csv"
            disabled={run.isPending}
            onChange={(event) => {
              // What was checked is no longer what would be sent.
              check.reset()
              run.reset()
              setFileError(undefined)
              setFile(event.target.files?.[0])
            }}
          />
          {!storesPhones && (
            <p className="max-w-prose text-sekunder">
              {t('import.phonesNotStored')}{' '}
              <TextLink to="/pengaturan">{t('lead.openPhoneSetting')}</TextLink>
            </p>
          )}
          <div>
            <Button
              type="submit"
              variant={preview === undefined ? 'primary' : 'secondary'}
              busy={check.isPending}
              disabled={run.isPending}
            >
              {t(check.isPending ? 'import.checking' : 'import.check')}
            </Button>
          </div>
        </form>
      </Card>
      {preview === undefined && (
        <Card as="div">
          <Table
            caption={t('import.columns')}
            columns={guide}
            rows={fileColumns}
            rowKey={({ name }) => name}
          />
        </Card>
      )}
      {preview !== undefined && file !== undefined && (
        <section className="flex flex-col gap-4.5">
          <div role="status">
            <h2 className="text-title">{t('import.preview')}</h2>
            <p>{t('import.previewNote')}</p>
          </div>
          <ImportResult job={preview} />
          {preview.ok_rows === 0 ? (
            <p>{t(nothingToImport)}</p>
          ) : (
            <div className="flex flex-col items-start gap-3">
              {run.error !== null &&
                (refusedFile(run.error) === undefined ? (
                  <ImportFailure error={run.error} />
                ) : (
                  <Notice tone="error">{refusedFile(run.error)}</Notice>
                ))}
              <Button
                busy={run.isPending}
                onClick={() => {
                  run.mutate(file)
                }}
              >
                {run.isPending
                  ? t('import.running')
                  : t('import.run', { count: formatNumber(preview.ok_rows) })}
              </Button>
            </div>
          )}
        </section>
      )}
    </>
  )
}

export function NewImport({ api }: { api: Api }) {
  usePageTitle(t('import.title'))
  const canEdit = useCanEdit()
  const leadsPath = useLeadsPath()

  return (
    <>
      <PageHeader title={t('import.title')}>
        <TextLink to={leadsPath}>{t('lead.back')}</TextLink>
      </PageHeader>
      {canEdit ? (
        <>
          <p className="max-w-prose">{t('import.intro')}</p>
          <ImportForm api={api} />
        </>
      ) : (
        <Notice>{t('import.forbidden')}</Notice>
      )}
    </>
  )
}
