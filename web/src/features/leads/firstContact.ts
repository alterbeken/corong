import { formatDuration } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'

export function firstContact(lead: Lead): string {
  if (lead.first_contacted_at !== null) {
    return t('leads.contactedAfter', {
      duration: formatDuration(lead.created_at, lead.first_contacted_at),
    })
  }
  return t(lead.stage === 'lost' ? 'leads.notContactedLost' : 'leads.notContacted')
}
