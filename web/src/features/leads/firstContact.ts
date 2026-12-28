import { formatDuration } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'

export function firstContact(lead: Lead): string {
  if (lead.first_contacted_at !== null) {
    const wait = Date.parse(lead.first_contacted_at) - Date.parse(lead.created_at)
    if (wait < 60_000) return t('leads.contactedAtOnce')
    return t('leads.contactedAfter', {
      duration: formatDuration(lead.created_at, lead.first_contacted_at),
    })
  }
  return t(lead.stage === 'lost' ? 'leads.notContactedLost' : 'leads.notContacted')
}
