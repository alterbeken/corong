import { Link } from 'react-router'

import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { openOf } from '../insights/rules'
import { leadsPath, type ReportFilters } from './filters'
import { groupOf, largestLeak, lostShare, stepsOf, type Leak, type OpenStage } from './funnelSteps'
import type { Funnel } from './queries'

interface OpenCountProps {
  count: number
  stage: OpenStage
  filters: ReportFilters
  today: string
  // What to show, if it is more than the number. The number has to be in it.
  children?: string
  // On the dark card, where the color of links cannot be read.
  onDark?: boolean
}

// Opens the list with exactly these leads.
export function OpenCount({
  count,
  stage,
  filters,
  today,
  children,
  onDark = false,
}: OpenCountProps) {
  const text = children ?? formatNumber(count)
  if (count === 0) return <>{text}</>
  return (
    <Link
      to={leadsPath(filters, stage, today)}
      aria-label={`${text}, ${t('funnel.openList', { stage: t(`stage.${stage}`) })}`}
      className={`inline-flex min-h-6 items-center rounded-titik font-semibold underline underline-offset-2 hover:decoration-2 max-md:-my-2.5 max-md:min-h-11 ${onDark ? 'text-kartu' : 'text-aksen'}`}
    >
      {text}
    </Link>
  )
}

const Square = ({ color }: { color: string }) => (
  <span aria-hidden="true" className={`size-3 shrink-0 rounded-titik ${color}`} />
)

const colors = { open: 'bg-corong-1', lost: 'bg-corong-3' }

function LeakNote({ step, byShare }: Leak) {
  const { stage, reached, lost } = step
  return (
    <p className="rounded-unsur bg-catatan px-4 py-3">
      {byShare ? (
        <>
          <strong>{t('funnel.leak')}</strong>{' '}
          {t(`funnel.leak.${stage}`, {
            reached: formatNumber(reached),
            lost: formatNumber(lost),
            share: formatPercent(lostShare(step)),
          })}
        </>
      ) : (
        t(`funnel.most.${stage}`, { lost: formatNumber(lost) })
      )}
    </p>
  )
}

function Key({ color, label, count }: { color: string; label: string; count: number }) {
  return (
    <li className="flex items-center gap-1.5">
      <Square color={color} />
      <span>
        {label} <strong className="tabular-nums">{formatNumber(count)}</strong>
      </span>
    </li>
  )
}

interface HeldUpProps {
  funnel: Funnel
  filters: ReportFilters
  today: string
}

// Where leads that were not won are, or were lost. Four bars on one scale. They repeat
// the numbers below them, so screen readers skip them.
export function HeldUp({ funnel, filters, today }: HeldUpProps) {
  const steps = stepsOf(funnel)
  const widest = Math.max(1, ...steps.map(({ held }) => held))
  const leak = largestLeak(steps)

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1">
        <Key color={colors.open} label={t('funnel.keyOpen')} count={openOf(groupOf(funnel))} />
        <Key color={colors.lost} label={t('stage.lost')} count={funnel.lost} />
      </ul>
      <ol className="flex flex-col gap-4">
        {steps.map(({ stage, label, reached, held, lost, open }) => (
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
            <div
              aria-hidden="true"
              className="flex h-7 gap-0.5 overflow-hidden rounded-dalam"
              style={{ width: `${String((held / widest) * 100)}%` }}
            >
              {open > 0 && <span className={colors.open} style={{ flexGrow: open }} />}
              {lost > 0 && <span className={colors.lost} style={{ flexGrow: lost }} />}
            </div>
            <p className="flex flex-wrap items-center gap-x-5 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Square color={colors.open} />
                <OpenCount count={open} stage={stage} filters={filters} today={today}>
                  {t('funnel.openCount', { count: formatNumber(open) })}
                </OpenCount>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Square color={colors.lost} />
                {t('funnel.lostCount', { count: formatNumber(lost) })}
              </span>
            </p>
          </li>
        ))}
      </ol>
      {leak !== undefined && <LeakNote {...leak} />}
    </div>
  )
}
