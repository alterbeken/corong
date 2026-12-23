import type { components } from './schema.gen'

type FieldError = components['schemas']['FieldError']

// A response the API refused. A request that never got an answer rejects with
// the browser's own error instead.
export class ApiError extends Error {
  readonly status: number
  readonly fields: FieldError[]

  constructor(status: number, fields: FieldError[] = []) {
    super(`the API answered ${String(status)}`)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
  }
}

// The generated types promise a problem document, but a proxy in front of the
// API can answer with plain text.
function fieldErrors(body: unknown): FieldError[] {
  if (typeof body !== 'object' || body === null || !('errors' in body)) return []
  return Array.isArray(body.errors) ? (body.errors as FieldError[]) : []
}

interface ApiResult<Data> {
  data?: Data
  error?: unknown
  response: Response
}

export function unwrap<Data>({ data, error, response }: ApiResult<Data>): Data {
  if (!response.ok || data === undefined) throw new ApiError(response.status, fieldErrors(error))
  return data
}
