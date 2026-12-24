import { t } from '../../lib/i18n'
import type { Funnel } from './queries'

export type FunnelStage = Funnel['stages'][number]

export interface Drop {
  // The stage these leads did not get to.
  before: FunnelStage['stage']
  label: string
  count: number
  // Of the leads that got to the stage before.
  share: number | null
  lost: number
  open: number
  largest: boolean
}

export const stageLabel = (stage: FunnelStage['stage']) =>
  t(stage === 'new' ? 'funnel.in' : `stage.${stage}`)

const dropLabels = {
  new: 'funnel.in',
  contacted: 'funnel.notContacted',
  qualified: 'funnel.notQualified',
  proposal: 'funnel.noProposal',
  won: 'funnel.notWon',
} as const

// Between two stages the funnel is a subtraction. The largest drop is the one
// that loses the largest share, because the first one would nearly always win by
// number.
export function drops({ stages }: Funnel): Drop[] {
  const steps = stages.slice(1).flatMap((next, index) => {
    const stage = stages[index]
    if (stage === undefined) return []
    return {
      before: next.stage,
      label: t(dropLabels[next.stage]),
      count: stage.reached - next.reached,
      share: next.from_previous === null ? null : 1 - next.from_previous,
      lost: stage.lost_here,
      open: stage.open_here,
    }
  })
  const highest = Math.max(...steps.map(({ share }) => share ?? 0))
  const largest = steps.find(({ share }) => highest > 0 && share === highest)
  return steps.map((step) => ({ ...step, largest: step === largest }))
}
