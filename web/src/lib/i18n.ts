// Every UI string goes through t() so English can be added later without
// touching components. Only Indonesian is filled in for now.
const id = {
  'app.name': 'Corong',
  'action.retry': 'Coba lagi',
  'loading.page': 'Memuat…',
  'loadFailed.title': 'Halaman ini gagal dimuat',
  'loadFailed.advice': 'Server tidak menjawab. Periksa koneksi internet, lalu coba lagi.',
  'notFound.title': 'Halaman tidak ditemukan',
  'notFound.advice': 'Alamatnya mungkin salah ketik, atau halamannya sudah dipindahkan.',
  'notFound.home': 'Buka halaman awal',
  'signIn.title': 'Masuk',
  'change.better': 'membaik',
  'change.worse': 'memburuk',
} as const

export type MessageKey = keyof typeof id

export function t(key: MessageKey): string {
  return id[key]
}
