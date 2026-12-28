import { formatNumber } from '../format'
import { t } from '../i18n'
import { ApiError, isWaking, mayHaveArrived } from './errors'
import { SessionChangedError } from './session'

// For failures nobody can correct in a form. Without an ApiError there was no
// answer at all.
export function failureMessage(error: unknown): string {
  if (error instanceof SessionChangedError) return t('failure.sessionChanged')
  if (!(error instanceof ApiError)) return t('failure.network')
  if (error.status === 403) return t('failure.forbidden')
  if (error.status === 429) {
    if (error.retryAfter === undefined) return t('failure.tooManySoon')
    return error.retryAfter > 90
      ? t('failure.tooManyMinutes', { minutes: formatNumber(Math.ceil(error.retryAfter / 60)) })
      : t('failure.tooMany', { seconds: formatNumber(error.retryAfter) })
  }
  // Unlike other trouble of the server, these two pass by themselves.
  if (error.status === 503 && error.retryAfter !== undefined) return t('failure.busy')
  if (isWaking(error)) return t('failure.waking')
  return t('failure.server')
}

// For a change that would be made twice, or refused, if it was made already.
export const changeFailure = (error: unknown): string =>
  mayHaveArrived(error) ? t('failure.lostAnswer') : failureMessage(error)

// Whoever wants to leave has to know that they are still signed in.
export function signOutFailure(error: unknown): string {
  const tooMany = error instanceof ApiError && error.status === 429
  return tooMany ? failureMessage(error) : t('signOut.failed')
}
