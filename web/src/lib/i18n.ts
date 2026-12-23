// Every UI string goes through t() so English can be added later without
// touching components. Only Indonesian is filled in for now.
const id = {
  'app.name': 'Corong',
  'app.purpose':
    'Lihat di tahap mana prospek Anda berhenti dan sumber mana yang paling sering menang.',
  'action.retry': 'Coba lagi',
  'loading.page': 'Memuat…',
  'loadFailed.title': 'Halaman ini gagal dimuat',
  'loadFailed.advice': 'Server tidak menjawab. Periksa koneksi internet, lalu coba lagi.',
  'notFound.title': 'Halaman tidak ditemukan',
  'notFound.advice': 'Alamatnya mungkin salah ketik, atau halamannya sudah dipindahkan.',
  'notFound.home': 'Buka halaman awal',
  'failure.network': 'Server tidak menjawab. Periksa koneksi internet, lalu coba lagi.',
  'failure.server': 'Server sedang bermasalah. Coba lagi beberapa menit lagi.',
  'field.organizationName': 'Nama usaha',
  'field.displayName': 'Nama Anda',
  'field.email': 'Email',
  'field.password': 'Kata sandi',
  'field.required': 'Wajib diisi.',
  'field.invalid': 'Isinya tidak bisa dipakai. Tulis dengan cara lain.',
  'field.invalidEmail': 'Alamat email belum lengkap. Contoh: nama@usaha.id',
  'field.tooLong': 'Terlalu panjang. Persingkat dulu.',
  'field.passwordTooShort': 'Terlalu pendek. Pakai minimal 10 karakter.',
  'field.passwordTooCommon': 'Kata sandi ini mudah ditebak. Pakai yang lain.',
  'password.show': 'Tampilkan kata sandi',
  'signIn.title': 'Masuk',
  'signIn.submit': 'Masuk',
  'signIn.busy': 'Sedang masuk…',
  'signIn.expired': 'Sesi Anda sudah berakhir. Masuk lagi untuk melanjutkan.',
  'signIn.wrong': 'Email atau kata sandi salah.',
  'signIn.noOrganization': 'Akun ini tidak terhubung ke usaha mana pun.',
  'signIn.noAccount': 'Belum punya akun?',
  'signIn.register': 'Daftarkan usaha Anda',
  'register.title': 'Daftarkan usaha Anda',
  'register.submit': 'Buat akun',
  'register.busy': 'Membuat akun…',
  'register.passwordHint': 'Minimal 10 karakter. Gabungan beberapa kata lebih mudah diingat.',
  'register.emailTaken': 'Email ini sudah terdaftar. Masuk, atau pakai email lain.',
  'register.hasAccount': 'Sudah punya akun?',
  'register.signIn': 'Masuk',
  'change.better': 'membaik',
  'change.worse': 'memburuk',
} as const

export type MessageKey = keyof typeof id

export function t(key: MessageKey): string {
  return id[key]
}
