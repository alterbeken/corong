import { formatDateTime, formatList, formatNumber, formatRupiah } from '../../lib/format'
import { t, type MessageKey } from '../../lib/i18n'
import { timezoneName } from '../../lib/timezones'
import { stages } from '../leads/stages'
import { roles, type AuditEntry } from './queries'

// What meta says depends on the action, and entries of an older version stay in
// the log. So nothing here relies on a value being there.
function roleName(value: unknown): string {
  const role = roles.find((candidate) => candidate === value)
  return role === undefined ? '?' : t(`role.${role}`)
}

function stageName(value: unknown): string {
  const stage = stages.find((candidate) => candidate === value)
  return stage === undefined ? '?' : t(`stage.${stage}`)
}

const leadFields: Partial<Record<string, MessageKey>> = {
  contact_name: 'activity.leadField.contact_name',
  contact_phone: 'activity.leadField.contact_phone',
  source_id: 'activity.leadField.source_id',
  partner_id: 'activity.leadField.partner_id',
  lost_reason: 'activity.leadField.lost_reason',
}

// Null is a lead without a value. Undefined is anything that is not an amount.
function amount(value: unknown): string | undefined {
  if (value === null) return t('activity.leadField.noValue')
  return typeof value === 'number' ? formatRupiah(value) : undefined
}

function valueChange(change: unknown): string {
  if (typeof change === 'object' && change !== null && 'from' in change && 'to' in change) {
    const from = amount(change.from)
    const to = amount(change.to)
    if (from !== undefined && to !== undefined) return t('activity.leadField.value', { from, to })
  }
  return t('activity.leadField.value_idr')
}

function moment(value: unknown, timeZone: string): string | undefined {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return undefined
  return formatDateTime(value, timeZone)
}

function arrivalChange(change: unknown, timeZone: string): string {
  if (typeof change === 'object' && change !== null && 'from' in change && 'to' in change) {
    const from = moment(change.from, timeZone)
    const to = moment(change.to, timeZone)
    if (from !== undefined && to !== undefined) return t('activity.leadField.arrival', { from, to })
  }
  return t('activity.leadField.created_at')
}

function leadChanges(meta: AuditEntry['meta'], timeZone: string): string {
  const fields: unknown[] = Array.isArray(meta.fields) ? meta.fields : []
  return formatList(
    fields
      .filter((field) => typeof field === 'string')
      .map((field) => {
        if (field === 'value_idr') return valueChange(meta.value_idr)
        if (field === 'created_at') return arrivalChange(meta.created_at, timeZone)
        const key = leadFields[field]
        return key === undefined ? field : t(key)
      }),
  )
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
export function describeEntry(
  { action, entity_name: entityName, meta }: AuditEntry,
  timeZone: string,
): string {
  const name = entityName ?? t('activity.unnamed')
  const role = roleName(meta.role)
  switch (action) {
    case 'lead.deleted': {
      const time = moment(meta.created_at, timeZone)
      return time === undefined
        ? t('activity.lead.deleted')
        : t('activity.lead.deletedAt', { stage: stageName(meta.stage), time })
    }
    case 'lead.updated': {
      const changed = leadChanges(meta, timeZone)
      return changed === ''
        ? t('activity.lead.updatedOnly', { name })
        : t('activity.lead.updated', { name, changes: changed })
    }
    case 'lead.move_undone': {
      const step = { name, from: stageName(meta.from), to: stageName(meta.to) }
      const time = moment(meta.occurred_at, timeZone)
      return time === undefined
        ? t('activity.lead.move_undone', step)
        : t('activity.lead.move_undone_at', { ...step, time })
    }
    case 'lead.note_deleted':
      return t('activity.lead.note_deleted', { name })
    case 'import.leads_deleted': {
      const count = typeof meta.leads === 'number' ? formatNumber(meta.leads) : '?'
      return typeof meta.won === 'number' && meta.won > 0
        ? t('activity.import.leads_deleted_won', { name, count, won: formatNumber(meta.won) })
        : t('activity.import.leads_deleted', { name, count })
    }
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
