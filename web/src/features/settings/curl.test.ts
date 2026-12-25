import { describe, expect, it } from 'vitest'

import { curlExample, shellQuote } from './curl'

describe('curl example', () => {
  const values = { origin: 'https://corong.example', key: 'corong_k7f2mq9x_rahasia' }

  it('keeps quotes in a name from ending the word', () => {
    expect(shellQuote("Toko Ma'ruf")).toBe(String.raw`'Toko Ma'\''ruf'`)
    const command = curlExample({ ...values, source: `Iklan "Jum'at"` })
    expect(command).toContain(String.raw`"source":"Iklan \"Jum'\''at\""`)
    expect(command).toContain("curl 'https://corong.example/api/v1/ingest/leads'")
    expect(command).toContain("-H 'Authorization: Bearer corong_k7f2mq9x_rahasia'")
    expect(command).not.toContain('Signature')
  })

  it('signs the time, the Idempotency-Key and the body when the key wants that', () => {
    const command = curlExample({ ...values, source: 'WhatsApp', secret: 'rahasia' })
    expect(command).toContain(String.raw`printf '%s\n%s\n%s' "$time" coba-1 "$body" |`)
    expect(command).toContain("-hmac 'rahasia'")
    expect(command).toContain('-H "X-Corong-Signature: t=$time,v1=$signature"')
  })
})
