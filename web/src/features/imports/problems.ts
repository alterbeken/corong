import { t, type MessageKey } from '../../lib/i18n'
import type { ImportJob, RowError } from './queries'

const messages: Partial<Record<string, MessageKey>> = {
  required: 'problem.required',
  too_long: 'problem.too_long',
  invalid: 'problem.invalid',
  invalid_phone: 'problem.invalid_phone',
  out_of_range: 'problem.out_of_range',
  invalid_amount: 'problem.invalid_amount',
  invalid_time: 'problem.invalid_time',
  in_future: 'problem.in_future',
  too_old: 'problem.too_old',
  out_of_order: 'problem.out_of_order',
  out_of_order_midnight: 'problem.out_of_order_midnight',
  stage_not_allowed: 'problem.stage_not_allowed',
  unknown_source: 'problem.unknown_source',
  unknown_partner: 'problem.unknown_partner',
  unknown_reason: 'problem.unknown_reason',
  not_lost: 'problem.not_lost',
}

// An import that is done tells what was true at its time.
const earlierMessages: Partial<Record<string, MessageKey>> = {
  ...messages,
  unknown_source: 'problem.unknown_source_then',
  unknown_partner: 'problem.unknown_partner_then',
}

export const problemText = (
  { code }: Pick<RowError, 'code'>,
  status: ImportJob['status'] = 'preview',
) => t((status === 'completed' ? earlierMessages : messages)[code] ?? 'problem.other')

// Which names of a preview do not exist yet, each kind only if there are any.
export function missingNames({ notices }: Pick<ImportJob, 'notices'>) {
  const some = (names = notices?.unknown_sources) =>
    names !== undefined && names.total > 0 ? names : undefined
  return { sources: some(), partners: some(notices?.unknown_partners) }
}

// Semicolons and a byte order mark, which is what a spreadsheet set to
// Indonesian opens without asking. The texts are our own, never the file's.
export function reportCsv({ errors, status }: Pick<ImportJob, 'errors' | 'status'>): string {
  const quote = (text: string) => `"${text.replaceAll('"', '""')}"`
  const lines = [
    [t('import.row'), t('import.column'), t('import.problem')].map(quote).join(';'),
    ...errors.map((error) =>
      [String(error.row), quote(error.field), quote(problemText(error, status))].join(';'),
    ),
  ]
  return `\ufeff${lines.join('\r\n')}\r\n`
}

const fileMessages: Partial<Record<string, MessageKey>> = {
  required: 'file.required',
  empty_file: 'file.empty_file',
  not_utf8: 'file.not_utf8',
  invalid_csv: 'file.invalid_csv',
  too_large: 'file.too_large',
  too_many_rows: 'file.too_many_rows',
  took_too_long: 'file.took_too_long',
  no_rows: 'file.no_rows',
}

// What is wrong with the file as a whole, or undefined if the API objected to
// something else.
export function fileProblem(fields: { field: string; code: string }[]): string | undefined {
  const columns = (code: string) =>
    fields
      .filter((error) => error.code === code)
      .map(({ field }) => field)
      .join(', ')
  const missing = columns('missing_column')
  const twice = columns('duplicate_column')
  if (missing !== '' || twice !== '') {
    return [
      missing !== '' && t('file.missing_column', { columns: missing }),
      twice !== '' && t('file.duplicate_column', { columns: twice }),
    ]
      .filter((text) => text !== false)
      .join(' ')
  }
  const key = fields.map(({ code }) => fileMessages[code]).find((found) => found !== undefined)
  return key === undefined ? undefined : t(key)
}
