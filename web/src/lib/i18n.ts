// Every UI string goes through t() so English can be added later without
// touching components. Only Indonesian is filled in for now.
const id = {
  'app.name': 'Corong',
  'apiStatus.checking': 'Memeriksa koneksi ke server…',
  'apiStatus.ready': 'Server dan database siap.',
  'apiStatus.down': 'Server tidak bisa dihubungi. Jalankan make dev lalu muat ulang halaman ini.',
  'change.better': 'membaik',
  'change.worse': 'memburuk',
} as const

export type MessageKey = keyof typeof id

export function t(key: MessageKey): string {
  return id[key]
}
