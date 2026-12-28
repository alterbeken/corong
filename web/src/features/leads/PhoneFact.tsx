import { useCanEdit, useMe } from '../../app/useMe'
import { TextLink } from '../../components/TextLink'
import { isDemoAccount } from '../../lib/deployment'
import { formatPhone } from '../../lib/format'
import { t, type MessageKey } from '../../lib/i18n'
import type { LeadDetail } from './queries'

// Why there is no button for a chat. A number that was given and is not here was not kept,
// because the organization did not keep any at that time.
function reasonFor(
  { lead, has_phone: hasPhone }: LeadDetail,
  storesPhones: boolean,
): MessageKey | undefined {
  if (lead.contact_phone !== null) return undefined
  if (!storesPhones) return hasPhone ? 'lead.noChatNotStored' : 'lead.noChatStoresNone'
  return hasPhone ? 'lead.noChatOlder' : 'lead.noChatNoPhone'
}

export function PhoneFact({ detail }: { detail: LeadDetail }) {
  const { organization, user } = useMe()
  const canEdit = useCanEdit()
  const { lead, has_phone: hasPhone, same_phone_leads: samePhone } = detail
  const storesPhones = organization.store_contact_phones
  // Viewers never have the button, whatever is stored. The demo has its own words next to it.
  let reason = reasonFor(detail, storesPhones)
  if (!canEdit) reason = isDemoAccount(user.email) ? undefined : 'lead.noChatViewer'

  return (
    <>
      {lead.contact_phone !== null
        ? formatPhone(lead.contact_phone)
        : t(hasPhone ? 'lead.phoneNotStored' : 'lead.phoneMissing')}
      {samePhone > 0 && (
        <span className="block">
          {/* Viewers cannot search by number, theirs is masked. */}
          {canEdit && lead.contact_phone !== null ? (
            <TextLink to={{ pathname: '/prospek', search: `q=${lead.contact_phone}` }}>
              {t('lead.samePhone', { count: samePhone })}
            </TextLink>
          ) : (
            t('lead.samePhone', { count: samePhone })
          )}
        </span>
      )}
      {reason !== undefined && (
        <span className="block text-label text-redup">
          {t(reason)}
          {canEdit && !storesPhones && (
            <span className="block">
              <TextLink to="/pengaturan">{t('lead.openPhoneSetting')}</TextLink>
            </span>
          )}
        </span>
      )}
    </>
  )
}
