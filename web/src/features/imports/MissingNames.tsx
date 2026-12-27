import { Card } from '../../components/Card'
import { TextLink } from '../../components/TextLink'
import { formatList, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { missingNames } from './problems'
import type { ImportJob, Notices } from './queries'

type Names = Notices['unknown_sources']

// In quotes, because a name can have commas of its own.
function listed({ names, total }: Names): string {
  const rest = total - names.length
  return formatList([
    ...names.map((name) => `“${name}”`),
    ...(rest > 0 ? [t('import.missingMore', { count: formatNumber(rest) })] : []),
  ])
}

function NameLists({ notices }: { notices: Notices | undefined }) {
  const { sources, partners } = missingNames({ notices })
  if (sources === undefined && partners === undefined) return null
  return (
    <div className="flex max-w-prose flex-col gap-1 wrap-anywhere">
      {sources !== undefined && (
        <p>{t('import.missingNames', { kind: t('sources.title'), names: listed(sources) })}</p>
      )}
      {partners !== undefined && (
        <p>{t('import.missingNames', { kind: t('partners.title'), names: listed(partners) })}</p>
      )}
    </div>
  )
}

// Sources and partners the file names and the business does not have. An import never adds
// them. The link opens a tab of its own, so the chosen file is still here afterwards.
export function MissingNames({ job, names }: { job: ImportJob; names?: Notices | undefined }) {
  const link = (
    <div>
      <TextLink to="/pengaturan/sumber" target="_blank" rel="noopener">
        {t('import.openReference')} {t('import.newTab')}
      </TextLink>
    </div>
  )
  if (job.status === 'completed') {
    const some = job.errors.some(
      ({ code }) => code === 'unknown_source' || code === 'unknown_partner',
    )
    // Beyond the reported rows only the check before it can tell.
    const { sources, partners } = missingNames({ notices: names })
    const later = job.errors_truncated && (sources !== undefined || partners !== undefined)
    return some || later ? (
      <Card as="div" tone="info">
        <p className="max-w-prose">{t('import.missingAfter')}</p>
        <NameLists notices={names} />
        {link}
      </Card>
    ) : null
  }

  const { sources, partners } = missingNames(job)
  if (sources === undefined && partners === undefined) return null
  const both = sources !== undefined && partners !== undefined
  const one = sources === undefined ? 'import.missingPartners' : 'import.missingSources'
  // The API cuts a name after 80 characters, which is as long as one can be.
  const tooLong = [...(sources?.names ?? []), ...(partners?.names ?? [])].some(
    (name) => name.endsWith('…') && name.length > 80,
  )
  return (
    <Card tone="info">
      <h3 className="text-title">{t(both ? 'import.missingBoth' : one)}</h3>
      <NameLists notices={job.notices} />
      <p className="max-w-prose">{t('import.missingAdvice')}</p>
      {tooLong && <p className="max-w-prose">{t('import.missingTooLong')}</p>}
      {job.ok_rows > 0 && <p className="max-w-prose">{t('import.missingFirst')}</p>}
      {link}
    </Card>
  )
}
