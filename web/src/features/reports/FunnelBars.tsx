import { formatDays, formatNumber, formatPercent, formatSignedNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { drops, stageLabel, type Drop } from './funnelSteps'
import type { Funnel } from './queries'

function DropLine({ drop }: { drop: Drop }) {
  return (
    <p className="py-1.5 text-label sm:pl-44">
      <strong className="tabular-nums">{formatSignedNumber(-drop.count)}</strong>{' '}
      {drop.largest ? (
        <strong>{t('funnel.largest', { drop: drop.label })}</strong>
      ) : (
        <span>{drop.label}</span>
      )}
      {drop.share !== null && ` (${formatPercent(drop.share)})`}
      {drop.count > 0 && (
        <span className="text-karbon">
          {': '}
          {t('funnel.split', { lost: formatNumber(drop.lost), open: formatNumber(drop.open) })}
        </span>
      )}
    </p>
  )
}

// How many leads got to every stage, and between the stages who did not get on.
// The bars repeat the numbers beside them, so screen readers skip them.
export function FunnelBars({ current, previous }: { current: Funnel; previous?: Funnel }) {
  const steps = drops(current)
  const widest = Math.max(
    1,
    ...[...current.stages, ...(previous?.stages ?? [])].map(({ reached }) => reached),
  )
  const width = (reached: number) => ({ width: `${String((reached / widest) * 100)}%` })

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-5 text-label">
        <li>
          <span aria-hidden="true" className="mr-1.5 inline-block h-3 w-6 bg-tinta align-middle" />
          {formatDays(current.from, current.to)}
        </li>
        {previous !== undefined && (
          <li className="text-karbon">
            <span
              aria-hidden="true"
              className="mr-1.5 inline-block h-1 w-6 bg-karbon align-middle"
            />
            {formatDays(previous.from, previous.to)}
          </li>
        )}
      </ul>
      <ol className="flex flex-col">
        {current.stages.map((stage, index) => {
          const before = previous?.stages[index]
          const drop = steps[index]
          const won = stage.stage === 'won'
          return (
            <li key={stage.stage}>
              <div
                className={`grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-1.5 sm:grid-cols-[10rem_1fr_9rem] ${won ? 'bg-rangkap font-semibold max-sm:px-2' : ''}`}
              >
                <span className={won ? 'sm:pl-3' : ''}>{stageLabel(stage.stage)}</span>
                <span aria-hidden="true" className="max-sm:order-last max-sm:col-span-2">
                  <span className="block h-4 bg-tinta" style={width(stage.reached)} />
                  {before !== undefined && (
                    <span className="mt-0.5 block h-1 bg-karbon" style={width(before.reached)} />
                  )}
                </span>
                <span className={`text-right tabular-nums ${won ? 'sm:pr-3' : ''}`}>
                  <strong>{formatNumber(stage.reached)}</strong>
                  {index > 0 && stage.from_first !== null && (
                    <span className="font-normal"> ({formatPercent(stage.from_first)})</span>
                  )}
                </span>
              </div>
              {drop !== undefined && <DropLine drop={drop} />}
            </li>
          )
        })}
      </ol>
      <p className="text-label text-karbon">{t('funnel.barsNote')}</p>
    </div>
  )
}
