import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { buttonClass, buttonVariants } from '../../components/buttonClass'
import { isDemoAccount } from '../../lib/deployment'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'
import { whatsappUrl } from './whatsapp'

// Once on a page with buttons that are switched off in the demo.
export function DemoNote() {
  if (!isDemoAccount(useMe().user.email)) return null
  return <p className="max-w-prose text-sekunder">{t('demo.buttonsOff')}</p>
}

// Nothing without a number that may be seen. Whoever tries the demo sees that there would be a
// button, but it opens nothing.
export function WhatsappLink({ lead }: { lead: Pick<Lead, 'contact_name' | 'contact_phone'> }) {
  const me = useMe()
  const url = whatsappUrl(lead, me)
  if (isDemoAccount(me.user.email)) {
    return (
      <Button variant="secondary" disabled>
        {t('leads.whatsapp')} <span className="sr-only">{lead.contact_name}</span>
      </Button>
    )
  }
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
