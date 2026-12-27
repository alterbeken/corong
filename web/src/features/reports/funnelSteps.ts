import { t } from '../../lib/i18n'
import { fewestLeads, type Group } from '../insights/rules'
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

// All leads of a funnel, as a group like any other.
export const groupOf = ({ stages, lost }: Funnel): Group => ({
  leads: stages[0]?.reached ?? 0,
  won: stages.at(-1)?.reached ?? 0,
  lost,
})

export interface Leak {
  step: Step
  // Whether it loses the largest share of the leads that got there, or only the most leads.
  byShare: boolean
}

// Where most leads are lost. Only lost ones count: the others can still get further.
// Undefined if nobody was lost.
export function largestLeak(steps: Step[]): Leak | undefined {
  // The first of those that are alike.
  const highest = (among: Step[], of: (step: Step) => number) =>
    among.find((step) => of(step) === Math.max(...among.map(of)))
  // A share of a handful of leads is mostly chance.
  const enough = steps.filter(({ reached, lost }) => reached >= fewestLeads && lost > 0)
  const byShare = highest(enough, lostShare)
  if (byShare !== undefined) return { step: byShare, byShare: true }
  const most = highest(steps, ({ lost }) => lost)
  return most === undefined || most.lost === 0 ? undefined : { step: most, byShare: false }
}
