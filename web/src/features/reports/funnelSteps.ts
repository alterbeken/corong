import { t } from '../../lib/i18n'
import type { Funnel } from './queries'

export type FunnelStage = Funnel['stages'][number]

// The stages a lead can still be in.
export type OpenStage = Exclude<FunnelStage['stage'], 'won'>

export interface Step {
  // Where these leads got to. The label says what they did not get to.
  stage: OpenStage
  label: string
  // How many got to this stage.
  reached: number
  // Of those, the ones that got no further: lost here, or still here.
  held: number
  lost: number
  open: number
}

export const stageLabel = (stage: FunnelStage['stage']) =>
  t(stage === 'new' ? 'funnel.in' : `stage.${stage}`)

const labels = {
  new: 'funnel.notContacted',
  contacted: 'funnel.notQualified',
  qualified: 'funnel.noProposal',
  proposal: 'funnel.notWon',
} as const

// The four places where leads stop on their way to being won.
export const stepsOf = ({ stages }: Funnel): Step[] =>
  stages.flatMap(({ stage, reached, lost_here: lost, open_here: open }) =>
    stage === 'won'
      ? []
      : [{ stage, label: t(labels[stage]), reached, held: lost + open, lost, open }],
  )

export const lostShare = ({ lost, reached }: Step) => (reached === 0 ? 0 : lost / reached)

// The step that loses the largest share of the leads that got there, because by number
// the first ones would nearly always win. Only lost leads count: the others can still
// get further. Undefined if nobody was lost.
export function largestLeak(steps: Step[]): Step | undefined {
  const highest = Math.max(0, ...steps.map(lostShare))
  return highest === 0 ? undefined : steps.find((step) => lostShare(step) === highest)
}
