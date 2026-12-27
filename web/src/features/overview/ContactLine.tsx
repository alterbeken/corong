import { useQuery } from '@tanstack/react-query'

import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { contactCountsQuery } from '../leads/queries'

// About today, so not about the period of the page. Nothing at all until the number is known:
// a failure must not read as nobody.
export function ContactLine({ api }: { api: Api }) {
  const { data } = useQuery(contactCountsQuery(api, {}))
  if (!data?.any_leads) return null
  const count = data.due + data.new + data.quiet
  if (count === 0) return <p>{t('contact.nobody')}</p>
  return (
    <TextLink to="/prospek?contact=due">
      {t('contact.count', { count: formatNumber(count) })}
    </TextLink>
  )
}
