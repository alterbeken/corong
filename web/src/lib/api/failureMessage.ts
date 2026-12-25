import { formatNumber } from '../format'
import { t } from '../i18n'
import { ApiError } from './errors'
import { SessionChangedError } from './session'

// For failures nobody can correct in a form. Without an ApiError there was no
// answer at all.
export function failureMessage(error: unknown): string {
  if (error instanceof SessionChangedError) return t('failure.sessionChanged')
  if (!(error instanceof ApiError)) return t('failure.network')
  if (error.status === 403) return t('failure.forbidden')
  if (error.status === 429) {
    return error.retryAfter === undefined
      ? t('failure.tooManySoon')
      : t('failure.tooMany', { seconds: formatNumber(error.retryAfter) })
  }
  // Unlike other trouble of the server, this passes by itself.
  if (error.status === 503 && error.retryAfter !== undefined) return t('failure.busy')
  return t('failure.server')
}
