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

export interface Leaks {
  // The step that loses the largest share of the leads that got there.
  share: Step
  // The one that loses the most, if that is another one.
  most?: Step
}

// Where most leads are lost. Only lost ones count: the others can still get further.
// Undefined if nobody was lost.
export function largestLeaks(steps: Step[]): Leaks | undefined {
  const most = Math.max(0, ...steps.map(({ lost }) => lost))
  if (most === 0) return undefined
  const highest = Math.max(...steps.map(lostShare))
  const shares = steps.filter((step) => lostShare(step) === highest)
  // With a tie, one step that is both says it in one sentence.
  const both = shares.find(({ lost }) => lost === most)
  if (both !== undefined) return { share: both }
  const [share] = shares
  return share && { share, most: steps.find(({ lost }) => lost === most) }
}
