import { useMe } from '../../app/useMe'
import { buttonClass, buttonVariants } from '../../components/buttonClass'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'
import { whatsappUrl } from './whatsapp'

// Nothing without a number that may be seen.
export function WhatsappLink({ lead }: { lead: Pick<Lead, 'contact_name' | 'contact_phone'> }) {
  const url = whatsappUrl(lead, useMe().role)
  if (url === undefined) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${buttonClass} inline-flex items-center ${buttonVariants.secondary}`}
    >
      {t('leads.whatsapp')}{' '}
      <span className="sr-only">{t('leads.whatsappAbout', { name: lead.contact_name })}</span>
    </a>
  )
}
