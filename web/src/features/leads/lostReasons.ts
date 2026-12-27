import type { components } from '../../lib/api/schema.gen'
import { t } from '../../lib/i18n'

export type LostReason = components['schemas']['LostReason']
// None is a lost lead without a reason.
export type LostFilter = components['schemas']['LostReasonFilter']

export const lostReasons: readonly LostReason[] = [
  'price',
  'no_reply',
  'elsewhere',
  'not_served',
  'only_asking',
  'other',
]

export const maxReasonText = 100

export const isLostReason = (text: string): text is LostReason =>
  (lostReasons as readonly string[]).includes(text)

export const isLostFilter = (text: string): text is LostFilter =>
  text === 'none' || isLostReason(text)

export const reasonName = (reason: LostFilter) => t(`lost.${reason}`)

export const reasonOptions = () =>
  lostReasons.map((reason) => ({ value: reason, label: reasonName(reason) }))

interface Written {
  lost_reason?: LostReason | null
  lost_reason_text?: string | null
}

// The reason in words. Undefined without one.
export function reasonText({ lost_reason: reason, lost_reason_text: text }: Written) {
  if (reason === null || reason === undefined) return undefined
  return text === null || text === undefined
    ? reasonName(reason)
    : t('lost.withText', { reason: reasonName(reason), text })
}
