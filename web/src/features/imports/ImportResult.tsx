import type { ReactNode } from 'react'

import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { KpiStrip, KpiTile } from '../../components/Kpi'
import { Table, type Column } from '../../components/Table'
import { saveAs } from '../../lib/download'
import { formatList, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { problemText, reportCsv } from './problems'
import { MissingNames } from './MissingNames'
import type { ImportJob, Notices, RowError } from './queries'

const shownErrors = 50

const columnsFor = (status: ImportJob['status']): Column<RowError & { key: string }>[] => [
  { header: t('import.row'), numeric: true, cell: ({ row }) => formatNumber(row) },
  { header: t('import.column'), cell: ({ field }) => field },
  { header: t('import.problem'), cell: (error) => problemText(error, status) },
]

// What the API would accept, but may not be what was meant.
function remarksOn({ notices }: ImportJob): string[] {
  if (notices === undefined) return []
  const remarks: string[] = []
  if (notices.rows_without_external_id > 0) {
    remarks.push(t('import.withoutCode', { count: formatNumber(notices.rows_without_external_id) }))
  }
  if (notices.rows_without_clock_time > 0) {
    remarks.push(t('import.withoutClock', { count: formatNumber(notices.rows_without_clock_time) }))
  }
  if (notices.ignored_columns.length > 0) {
    // In quotes, because a header can have commas of its own.
    const columns = formatList(notices.ignored_columns.map((name) => `“${name}”`))
    remarks.push(t('import.ignoredColumns', { columns }))
  }
  return remarks
}

interface ImportResultProps {
  job: ImportJob
  names?: Notices | undefined
  children?: ReactNode
}

// The counts of an import or its preview, and what is wrong with which row.
// Names are what the check before an import found missing. The import itself does not know.
// Children come before the list of problems, which can be long.
export function ImportResult({ job, names, children }: ImportResultProps) {
  const rows = job.errors
    .slice(0, shownErrors)
    .map((error, index) => ({ ...error, key: String(index) }))
  const remarks = remarksOn(job)

  return (
    <>
      <KpiStrip>
        <KpiTile label={t('import.rows')} value={formatNumber(job.total_rows)} />
        <KpiTile
          label={t(job.status === 'preview' ? 'import.ready' : 'import.imported')}
          value={formatNumber(job.ok_rows)}
        />
        <KpiTile label={t('import.duplicate')} value={formatNumber(job.duplicate_rows)} />
        <KpiTile label={t('import.failed')} value={formatNumber(job.error_rows)} />
      </KpiStrip>
      <MissingNames job={job} names={names} />
      {remarks.length > 0 && (
        <Card tone="info">
          <h3 className="text-title">{t('import.notices')}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 wrap-anywhere">
            {remarks.map((remark) => (
              <li key={remark}>{remark}</li>
            ))}
          </ul>
        </Card>
      )}
      {children}
      {rows.length > 0 && (
        <Card as="div">
          <Table
            caption={t('import.errors')}
            columns={columnsFor(job.status)}
            rows={rows}
            rowKey={({ key }) => key}
            narrow="table"
          />
          {job.errors.length > shownErrors && (
            <p>
              {t('import.errorsShown', {
                shown: shownErrors,
                total: formatNumber(job.errors.length),
              })}
            </p>
          )}
          {job.errors_truncated && <p>{t('import.errorsTruncated')}</p>}
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                const report = new Blob([reportCsv(job)], { type: 'text/csv;charset=utf-8' })
                saveAs(report, `masalah-${job.filename.replace(/\.csv$/i, '')}.csv`)
              }}
            >
              {t('import.report')}
            </Button>
          </div>
        </Card>
      )}
    </>
  )
}
