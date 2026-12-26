import { Link } from 'react-router'

import { formatDays, formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { fewestLeads } from '../insights/rules'
import { leadsPath, type ReportFilters } from './filters'
import {
  largestLeaks,
  lostShare,
  stepsOf,
  type Leaks,
  type OpenStage,
  type Step,
} from './funnelSteps'
import type { Funnel } from './queries'

interface OpenCountProps {
  count: number
  stage: OpenStage
  filters: ReportFilters
  // What to show, if it is more than the number. The number has to be in it.
  children?: string
}

// Opens the list with exactly these leads.
export function OpenCount({ count, stage, filters, children }: OpenCountProps) {
  const text = children ?? formatNumber(count)
  if (count === 0) return <>{text}</>
  return (
    <Link
      to={leadsPath(filters, stage)}
      aria-label={`${text}, ${t('funnel.openList', { stage: t(`stage.${stage}`) })}`}
      className="inline-flex min-h-6 items-center rounded-titik font-semibold text-aksen underline underline-offset-2 hover:decoration-2 max-md:-my-2.5 max-md:min-h-11"
    >
      {text}
    </Link>
  )
}

const Square = ({ color }: { color: string }) => (
  <span aria-hidden="true" className={`size-3 shrink-0 rounded-titik ${color}`} />
)

const colors = { open: 'bg-corong-1', lost: 'bg-corong-3' }

// What came in and what became of it, in one sentence.
function Lead({ funnel, steps }: { funnel: Funnel; steps: Step[] }) {
  const leads = funnel.stages[0]?.reached ?? 0
  const won = funnel.stages.at(-1)?.reached ?? 0
  const rest = leads - won
  const open = steps.reduce((sum, step) => sum + step.open, 0)
  return (
    <p className="max-w-prose text-sekunder">
      {won === 0
        ? t('funnel.leadNoneWon', { leads: formatNumber(leads) })
        : t('funnel.lead', { leads: formatNumber(leads), won: formatNumber(won) })}
      {rest > 0 && (
        <>
          {won > 0 && ` ${t('funnel.rest', { rest: formatNumber(rest) })}`}{' '}
          <strong>{t('funnel.lostCount', { count: formatNumber(funnel.lost) })}</strong>,{' '}
          <strong>{t('funnel.openCount', { count: formatNumber(open) })}</strong>.
        </>
      )}
    </p>
  )
}

function LeakNote({ share, most, passedOver }: Leaks) {
  const numbers = share && {
    reached: formatNumber(share.reached),
    lost: formatNumber(share.lost),
    share: formatPercent(lostShare(share)),
  }
  return (
    <p className="rounded-unsur bg-catatan px-4 py-3">
      {most !== undefined && (
        <>
          <strong>{t(`funnel.most.${most.stage}`)}</strong>{' '}
          {t('funnel.mostLost', { lost: formatNumber(most.lost) })}
          {share && ` ${t(`funnel.share.${share.stage}`, numbers)}`}
        </>
      )}
      {most === undefined && share && (
        <>
          <strong>{t('funnel.leak')}</strong> {t(`funnel.leak.${share.stage}`, numbers)}
        </>
      )}
      {passedOver && ` ${t('funnel.passedOver', { count: fewestLeads })}`}
    </p>
  )
}

interface HeldUpProps {
  funnel: Funnel
  filters: ReportFilters
  // Only where it can be compared.
  previous?: Funnel
}

// Where leads that were not won are, or were lost. Four bars on one scale. They repeat
// the numbers below them, so screen readers skip them.
export function HeldUp({ funnel, filters, previous }: HeldUpProps) {
  const steps = stepsOf(funnel)
  const before = previous && stepsOf(previous)
  const widest = Math.max(1, ...[...steps, ...(before ?? [])].map(({ held }) => held))
  const width = (count: number) => ({ width: `${String((count / widest) * 100)}%` })
  const leaks = largestLeaks(steps)

  return (
    <div className="flex flex-col gap-4">
      <Lead funnel={funnel} steps={steps} />
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-label">
        <li className="flex items-center gap-1.5">
          <Square color={colors.open} />
          {t('funnel.keyOpen')}
        </li>
        <li className="flex items-center gap-1.5">
          <Square color={colors.lost} />
          {t('funnel.keyLost')}
        </li>
        {previous !== undefined && (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-1 w-6 rounded-titik bg-tepi" />
            {formatDays(previous.from, previous.to)}
          </li>
        )}
      </ul>
      <ol className="flex flex-col gap-4">
        {steps.map((step, index) => {
          const { stage, label, reached, held, lost, open } = step
          const then = before?.[index]
          return (
            <li key={stage} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="font-bold">{label}</h3>
                {reached > 0 && (
                  <p className="text-label text-redup">
                    {t(`funnel.of.${stage}`, {
                      share: formatPercent(held / reached),
                      reached: formatNumber(reached),
                    })}
                  </p>
                )}
              </div>
              <p className="text-label text-redup">{t(`stage.${stage}.about`)}</p>
              <div aria-hidden="true" className="pt-0.5">
                <div className="flex h-7 gap-0.5 overflow-hidden rounded-dalam" style={width(held)}>
                  {open > 0 && <span className={colors.open} style={{ flexGrow: open }} />}
                  {lost > 0 && <span className={colors.lost} style={{ flexGrow: lost }} />}
                </div>
                {then !== undefined && (
                  <div className="mt-0.5 h-1 rounded-titik bg-tepi" style={width(then.held)} />
                )}
              </div>
              <p className="flex flex-wrap items-center gap-x-5 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Square color={colors.open} />
                  <OpenCount count={open} stage={stage} filters={filters}>
                    {t('funnel.openCount', { count: formatNumber(open) })}
                  </OpenCount>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Square color={colors.lost} />
                  {t('funnel.lostCount', { count: formatNumber(lost) })}
                </span>
                {then !== undefined && (
                  <span className="text-label text-redup">
                    {t('funnel.heldBefore', { count: formatNumber(then.held) })}
                  </span>
                )}
              </p>
            </li>
          )
        })}
      </ol>
      {leaks !== undefined && <LeakNote {...leaks} />}
    </div>
  )
}
