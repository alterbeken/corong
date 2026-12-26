import { formatList, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { roles, type AuditEntry } from './queries'
import { timezoneName } from './timezones'

// What meta says depends on the action, and entries of an older version stay in
// the log. So nothing here relies on a value being there.
function roleName(value: unknown): string {
  const role = roles.find((candidate) => candidate === value)
  return role === undefined ? '?' : t(`role.${role}`)
}

function changes(meta: AuditEntry['meta']): string {
  const list: string[] = []
  if (typeof meta.name === 'string') list.push(t('activity.change.name', { value: meta.name }))
  if (typeof meta.timezone === 'string') {
    list.push(t('activity.change.timezone', { value: timezoneName(meta.timezone) }))
  }
  if (typeof meta.store_contact_phones === 'boolean') {
    list.push(
      t(meta.store_contact_phones ? 'activity.change.phonesOn' : 'activity.change.phonesOff'),
    )
  }
  return formatList(list)
}

// One entry as a sentence. An action this version does not know is shown by the
// name the API gives it.
export function describeEntry({ action, entity_name: entityName, meta }: AuditEntry): string {
  const name = entityName ?? t('activity.unnamed')
  const role = roleName(meta.role)
  switch (action) {
    case 'lead.deleted':
      return t('activity.lead.deleted')
    case 'leads.exported':
      return t('activity.leads.exported', {
        count: typeof meta.rows === 'number' ? formatNumber(meta.rows) : '?',
      })
    case 'api_key.created':
      return t('activity.api_key.created', { name })
    case 'api_key.revoked':
      return t('activity.api_key.revoked', { name })
    case 'member.role_changed':
      return t('activity.member.role_changed', {
        name,
        from: roleName(meta.from),
        to: roleName(meta.to),
      })
    case 'member.removed':
      return t('activity.member.removed', { name, role })
    case 'invite.created':
      return entityName === null
        ? t('activity.invite.createdGone', { role })
        : t('activity.invite.created', { name, role })
    case 'invite.accepted':
      return t('activity.invite.accepted', { role })
    case 'invite.restored':
      return t('activity.invite.restored', { role })
    case 'invite.revoked':
      if (meta.reason === 'sender') return t('activity.invite.sender', { role })
      if (meta.reason === 'replaced') return t('activity.invite.replaced', { role })
      if (meta.reason === 'not_sent') return t('activity.invite.not_sent', { role })
      return t('activity.invite.revoked', { role })
    case 'organization.updated':
      return t('activity.organization.updated', { changes: changes(meta) })
    default:
      return action
  }
}
