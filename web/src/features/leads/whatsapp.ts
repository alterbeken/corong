import type { Me } from '../../app/useMe'
import { isDemoAccount } from '../../lib/deployment'
import type { Lead } from './queries'

// Opens a chat with the lead, without a message. Undefined if there is no number, or if the
// API only gives a part of it: viewers get it masked, see docs/authz.md. Whatever is not a
// plain number with a country code makes no link either.
//
// Never for the demo account: its leads are made up, but their numbers can belong to somebody.
export function whatsappUrl(
  { contact_phone: phone }: Pick<Lead, 'contact_phone'>,
  { role, user }: Pick<Me, 'role' | 'user'>,
): string | undefined {
  if (isDemoAccount(user.email)) return undefined
  if (role === 'viewer' || phone === null || !/^[1-9]\d{7,14}$/.test(phone)) return undefined
  return `https://wa.me/${phone}`
}
