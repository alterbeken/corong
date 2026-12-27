import { Card } from '../../components/Card'
import { TextLink } from '../../components/TextLink'
import { formatList, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { missingNames } from './problems'
import type { ImportJob } from './queries'

type Names = NonNullable<ImportJob['notices']>['unknown_sources']

// In quotes, because a name can have commas of its own.
function listed({ names, total }: Names): string {
  const rest = total - names.length
  return formatList([
    ...names.map((name) => `“${name}”`),
    ...(rest > 0 ? [t('import.missingMore', { count: formatNumber(rest) })] : []),
  ])
}

// Sources and partners the file names and the business does not have. An import never adds
// them. The link opens a tab of its own, so the chosen file is still here afterwards. Once
// the import is done the names are gone, and only the rows are known.
export function MissingNames({ job }: { job: ImportJob }) {
  const link = (
    <TextLink to="/pengaturan/sumber" target="_blank" rel="noopener">
      {t('import.openReference')} {t('import.newTab')}
    </TextLink>
  )
  if (job.status === 'completed') {
    const some = job.errors.some(
      ({ code }) => code === 'unknown_source' || code === 'unknown_partner',
    )
    return some ? (
      <Card as="div" tone="info">
        <p className="max-w-prose">{t('import.missingAfter')}</p>
        <div>{link}</div>
      </Card>
    ) : null
  }

  const { sources, partners } = missingNames(job)
  if (sources === undefined && partners === undefined) return null
  const both = sources !== undefined && partners !== undefined
  const one = sources === undefined ? 'import.missingPartners' : 'import.missingSources'
  return (
    <Card tone="info">
      <h3 className="text-title">{t(both ? 'import.missingBoth' : one)}</h3>
      <div className="flex max-w-prose flex-col gap-1 wrap-anywhere">
        {sources !== undefined && (
          <p>{t('import.missingNames', { kind: t('sources.title'), names: listed(sources) })}</p>
        )}
        {partners !== undefined && (
          <p>{t('import.missingNames', { kind: t('partners.title'), names: listed(partners) })}</p>
        )}
      </div>
      <p className="max-w-prose">{t('import.missingAdvice')}</p>
      {job.ok_rows > 0 && <p className="max-w-prose">{t('import.missingFirst')}</p>}
      <div>{link}</div>
    </Card>
  )
}
