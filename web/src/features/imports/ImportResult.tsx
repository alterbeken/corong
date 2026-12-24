import { Button } from '../../components/Button'
import { KpiStrip, KpiTile } from '../../components/Kpi'
import { Table, type Column } from '../../components/Table'
import { saveAs } from '../../lib/download'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { problemText, reportCsv } from './problems'
import type { ImportJob, RowError } from './queries'

const shownErrors = 50

const columns: Column<RowError & { key: string }>[] = [
  { header: t('import.row'), numeric: true, cell: ({ row }) => formatNumber(row) },
  { header: t('import.column'), cell: ({ field }) => field },
  { header: t('import.problem'), cell: (error) => problemText(error) },
]

// The counts of an import or its preview, and what is wrong with which row.
export function ImportResult({ job }: { job: ImportJob }) {
  const rows = job.errors
    .slice(0, shownErrors)
    .map((error, index) => ({ ...error, key: String(index) }))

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
      {rows.length > 0 && (
        <section className="flex max-w-3xl flex-col items-start gap-4">
          <Table
            caption={t('import.errors')}
            columns={columns}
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
          <Button
            variant="secondary"
            onClick={() => {
              const report = new Blob([reportCsv(job.errors)], { type: 'text/csv;charset=utf-8' })
              saveAs(report, `masalah-${job.filename.replace(/\.csv$/i, '')}.csv`)
            }}
          >
            {t('import.report')}
          </Button>
        </section>
      )}
    </>
  )
}
