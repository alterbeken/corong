// Commands for someone to paste into a shell. Names can have quotes in them, so
// every value is quoted as one word.
export const shellQuote = (text: string) => `'${text.replaceAll("'", String.raw`'\''`)}'`

interface Example {
  origin: string
  key: string
  source: string
  // Only for a key that requires signatures.
  secret?: string
}

export function curlExample({ origin, key, source, secret }: Example): string {
  const url = shellQuote(`${origin}/api/v1/ingest/leads`)
  const body = shellQuote(
    JSON.stringify({ leads: [{ contact_name: 'Rizal Hutagalung', source, external_id: 'WEB-1' }] }),
  )
  const authorization = shellQuote(`Authorization: Bearer ${key}`)
  const lines = (parts: string[]) => parts.join(' \\\n  ')
  if (secret === undefined) {
    return lines([
      `curl ${url}`,
      `-H ${authorization}`,
      "-H 'Content-Type: application/json'",
      "-H 'Idempotency-Key: coba-1'",
      `-d ${body}`,
    ])
  }
  return [
    `body=${body}`,
    'time=$(date +%s)',
    // The time, the Idempotency-Key and the exact body, one per line.
    String.raw`signature=$(printf '%s\n%s\n%s' "$time" coba-1 "$body" |`,
    `  openssl dgst -sha256 -hmac ${shellQuote(secret)} | sed 's/^.* //')`,
    lines([
      `curl ${url}`,
      `-H ${authorization}`,
      "-H 'Content-Type: application/json'",
      "-H 'Idempotency-Key: coba-1'",
      '-H "X-Corong-Signature: t=$time,v1=$signature"',
      '-d "$body"',
    ]),
  ].join('\n')
}
