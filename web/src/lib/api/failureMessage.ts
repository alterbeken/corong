import { t } from '../i18n'
import { ApiError } from './errors'

// For failures nobody can correct in a form. Without an ApiError there was no
// answer at all.
export function failureMessage(error: unknown): string {
  return t(error instanceof ApiError ? 'failure.server' : 'failure.network')
}
