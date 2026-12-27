import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { meQuery } from '../../app/queries'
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
import { FileChangedError, importQuery, sendFile, type ImportJob } from './queries'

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
  { name: 'lost_reason', meaning: t('column.lost_reason'), example: 'Harga' },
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
          {' · '}
          <TextLink inline to={`/prospek/impor/${earlier.import_id}`}>
            {t('import.repeatedResult')}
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
  const [fileError, setFileError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const result = useRef<HTMLHeadingElement>(null)
  // An answer about any other file comes too late.
  const chosen = useRef<File>(undefined)
  // What the last check said, and about which file. It stays while that file is checked
  // again by itself.
  const [checked, setChecked] = useState<{ file: File; job: ImportJob }>()
  const preview = checked?.job

  const check = useMutation({
    mutationFn: (file: File) => sendFile(api, { file, dryRun: true, headers }),
    onSuccess: (job, file) => {
      if (file === chosen.current) setChecked({ file, job })
    },
    onError: (error, file) => {
      if (file !== chosen.current) return
      setChecked(undefined)
      if (refusedFile(error) !== undefined) input.current?.focus()
    },
  })
  const run = useMutation({
    mutationFn: (file: File) => sendFile(api, { file, dryRun: false, headers }),
    onSuccess: async (job) => {
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
      if (job.id === undefined) return
      // Old from the start, because it does not say how many of the leads are left.
      queryClient.setQueryData(importQuery(api, job.id).queryKey, job, { updatedAt: 0 })
      // With another number of rows left out, a name was added since the check.
      const names = job.error_rows === preview?.error_rows ? preview.notices : undefined
      await navigate(`/prospek/impor/${job.id}`, { replace: true, state: { names } })
    },
    onError: (error) => {
      // Somebody else was faster, so what the check said is no longer true.
      if (error instanceof ApiError && error.importedFile !== undefined) setChecked(undefined)
    },
  })

  const problem = refusedFile(check.error)
  const failure = check.error ?? (preview === undefined ? run.error : null)
  const { sources, partners } = missingNames(preview ?? {})
  const waiting = sources !== undefined || partners !== undefined
  let nothingToImport: MessageKey = waiting ? 'import.nothingYet' : 'import.nothing'
  if (preview?.error_rows === 0) nothingToImport = 'import.allKnown'

  // Whoever comes back has probably added the names. Then the numbers here and on the
  // button would be those from before.
  const returned = useRef(false)
  const busy = check.isPending || run.isPending
  const checkAgain = useEffectEvent(() => {
    if (!returned.current || busy || checked === undefined) return
    returned.current = false
    // Why the import failed has to be read first.
    if (run.error === null) check.mutate(checked.file)
  })
  useEffect(() => {
    if (!waiting) return
    const heading = result.current
    // Two windows next to each other are both visible, and a phone may not say anything
    // about the focus. Coming back can be two events, and is one return.
    let away = document.visibilityState !== 'visible' || !document.hasFocus()
    const leave = () => {
      away = true
    }
    const comeBack = () => {
      if (!away) return
      away = false
      returned.current = true
      checkAgain()
    }
    const show = () => {
      if (document.visibilityState === 'visible') comeBack()
      else leave()
    }
    document.addEventListener('visibilitychange', show)
    window.addEventListener('blur', leave)
    window.addEventListener('focus', comeBack)
    return () => {
      document.removeEventListener('visibilitychange', show)
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', comeBack)
      returned.current = false
      // The link that was used to leave is gone together with the names.
      if (document.activeElement === document.body) heading?.focus()
    }
  }, [waiting])

  // Somebody can come back during a check that has not seen the last name yet.
  useEffect(() => {
    if (!busy) checkAgain()
  }, [busy])

  // AppShell notices a new setting when this tab is shown again. A window next to this one
  // never hid it.
  useEffect(() => {
    const askAgain = () => {
      void queryClient.invalidateQueries(
        { queryKey: meQuery(api).queryKey },
        { cancelRefetch: false },
      )
    }
    window.addEventListener('focus', askAgain)
    return () => {
      window.removeEventListener('focus', askAgain)
    }
  }, [api, queryClient])

  // The link that was used to leave is gone together with the remark about phone numbers.
  const remarked = useRef(!storesPhones)
  useEffect(() => {
    if (remarked.current && storesPhones && document.activeElement === document.body) {
      input.current?.focus({ preventScroll: true })
    }
    remarked.current = !storesPhones
  }, [storesPhones])

  // What had the focus may be gone together with the result.
  useEffect(() => {
    if (failure !== null && !busy && document.activeElement === document.body) {
      input.current?.focus()
    }
  }, [failure, busy])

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
            chosen.current = file
            check.reset()
            run.reset()
            setChecked(undefined)
            setFileError(undefined)
            if (file === undefined || file.size > maxFileBytes) {
              setFileError(t(file === undefined ? 'file.required' : 'file.too_large'))
              input.current?.focus()
            } else {
              check.mutate(file)
            }
          }}
          className="flex flex-col gap-4"
        >
          {failure !== null && problem === undefined && <ImportFailure error={failure} />}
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
              setChecked(undefined)
              setFileError(undefined)
              chosen.current = event.target.files?.[0]
            }}
          />
          {!storesPhones && (
            <p className="max-w-prose text-sekunder">
              {t('import.phonesNotStored')}{' '}
              <TextLink to="/pengaturan" target="_blank" rel="noopener">
                {t('lead.openPhoneSetting')} {t('import.newTab')}
              </TextLink>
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
      {checked !== undefined && preview !== undefined && (
        <section className="flex flex-col gap-4.5">
          <div role="status">
            <h2 ref={result} tabIndex={-1} className="text-title">
              {t('import.preview')}
            </h2>
            <p>{t(check.isPending ? 'import.checking' : 'import.previewNote')}</p>
          </div>
          <ImportResult job={preview}>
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
                  busy={busy}
                  onClick={() => {
                    run.mutate(checked.file)
                  }}
                >
                  {run.isPending
                    ? t('import.running')
                    : t('import.run', { count: formatNumber(preview.ok_rows) })}
                </Button>
              </div>
            )}
          </ImportResult>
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
