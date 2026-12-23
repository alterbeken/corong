import type { components } from '../../lib/api/schema.gen'

export type Stage = components['schemas']['Stage']

export const stages: readonly Stage[] = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']

// The same rule as in the API: forward only, and won or lost is the end.
export const nextStages = (stage: Stage): Stage[] =>
  stage === 'won' || stage === 'lost' ? [] : stages.slice(stages.indexOf(stage) + 1)
