import type { components } from './schema.gen'

type FieldError = components['schemas']['FieldError']
type ImportedFile = components['schemas']['ImportedFile']

// A response the API refused. A request that never got an answer rejects with
// the browser's own error instead.
export class ApiError extends Error {
  readonly status: number
  readonly fields: FieldError[]
  // Seconds, if the API said how long to wait.
  readonly retryAfter: number | undefined
  // The import whose leads keep a file from being imported again.
  readonly importedFile: ImportedFile | undefined

  constructor(
    status: number,
    fields: FieldError[] = [],
    retryAfter?: number,
    importedFile?: ImportedFile,
  ) {
    super(`the API answered ${String(status)}`)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
    this.retryAfter = retryAfter
    this.importedFile = importedFile
  }
}

// The generated types promise a problem document, but a proxy in front of the
// API can answer with plain text.
function fieldErrors(body: unknown): FieldError[] {
  if (typeof body !== 'object' || body === null || !('errors' in body)) return []
  return Array.isArray(body.errors) ? (body.errors as FieldError[]) : []
}

function importedFile(body: unknown): ImportedFile | undefined {
  if (typeof body !== 'object' || body === null || !('imported_file' in body)) return undefined
  return body.imported_file as ImportedFile
}

export function refusal(response: Response, body?: unknown): ApiError {
  // A proxy may send a date here, which is not worth reading.
  const seconds = Number.parseInt(response.headers.get('Retry-After') ?? '', 10)
  return new ApiError(
    response.status,
    fieldErrors(body),
    Number.isNaN(seconds) ? undefined : seconds,
    importedFile(body),
  )
}

// web/worker/proxy.ts answers like this while the host starts the API. A 502 of another
// proxy does not say when to come back.
export const isWaking = (error: unknown) =>
  error instanceof ApiError && error.status === 502 && error.retryAfter !== undefined

// A change was sent, and then the connection broke.
export class LostAnswerError extends Error {
  constructor(cause: unknown) {
    super('the answer to a change got lost', { cause })
    this.name = 'LostAnswerError'
  }
}

// Without an answer nobody knows whether a change was made. The proxy says 504 then.
export const mayHaveArrived = (error: unknown) =>
  error instanceof LostAnswerError || (error instanceof ApiError && error.status === 504)

export interface ApiResult<Data> {
  data?: Data
  error?: unknown
  response: Response
}

export function unwrap<Data>({ data, error, response }: ApiResult<Data>): Data {
  if (!response.ok || data === undefined) throw refusal(response, error)
  return data
}
