import tokensCss from './tokens.css?raw'

export type Theme = 'light' | 'dark'

const text = 4.5
const shape = 3

// Text needs 4.5:1, and borders and bars that carry meaning 3:1 (WCAG 2.2, 1.4.3 and
// 1.4.11). The colors of the sources and the faint bars are missing on purpose: some
// stay below 3:1, so their name and number always stand next to them.
export const colorPairs = [
  { use: 'Teks utama di halaman', text: 'tinta', background: 'latar', minimum: text },
  { use: 'Teks utama di kartu', text: 'tinta', background: 'kartu', minimum: text },
  { use: 'Teks di baris hasil dan terpilih', text: 'tinta', background: 'lembut', minimum: text },
  { use: 'Teks di catatan', text: 'tinta', background: 'catatan', minimum: text },
  { use: 'Teks di pemberitahuan', text: 'tinta', background: 'info', minimum: text },
  { use: 'Teks sekunder di halaman', text: 'sekunder', background: 'latar', minimum: text },
  { use: 'Teks sekunder di kartu', text: 'sekunder', background: 'kartu', minimum: text },
  { use: 'Teks redup di halaman', text: 'redup', background: 'latar', minimum: text },
  { use: 'Teks redup di kartu', text: 'redup', background: 'kartu', minimum: text },
  { use: 'Teks redup di baris hasil', text: 'redup', background: 'lembut', minimum: text },
  { use: 'Teks redup di catatan', text: 'redup', background: 'catatan', minimum: text },
  { use: 'Teks redup di pemberitahuan', text: 'redup', background: 'info', minimum: text },
  { use: 'Tautan di halaman', text: 'aksen', background: 'latar', minimum: text },
  { use: 'Tautan di kartu', text: 'aksen', background: 'kartu', minimum: text },
  { use: 'Tautan di catatan', text: 'aksen', background: 'catatan', minimum: text },
  { use: 'Tautan di pemberitahuan', text: 'aksen', background: 'info', minimum: text },
  { use: 'Teks tombol utama', text: 'kartu', background: 'aksen', minimum: text },
  { use: 'Teks tombol kedua', text: 'aksen', background: 'lembut', minimum: text },
  { use: 'Teks tombol hapus', text: 'kartu', background: 'buruk', minimum: text },
  { use: 'Angka di kartu gelap', text: 'hutan-teks', background: 'hutan', minimum: text },
  { use: 'Keterangan di kartu gelap', text: 'hutan-redup', background: 'hutan', minimum: text },
  { use: 'Memburuk dan galat di halaman', text: 'buruk', background: 'latar', minimum: text },
  { use: 'Memburuk dan galat di kartu', text: 'buruk', background: 'kartu', minimum: text },
  { use: 'Memburuk di baris hasil', text: 'buruk', background: 'lembut', minimum: text },
  { use: 'Pemberitahuan galat', text: 'buruk', background: 'galat', minimum: text },
  { use: 'Membaik di halaman', text: 'baik', background: 'latar', minimum: text },
  { use: 'Membaik di kartu', text: 'baik', background: 'kartu', minimum: text },
  { use: 'Membaik di baris hasil', text: 'baik', background: 'lembut', minimum: text },
  { use: 'Garis tepi input', text: 'tepi', background: 'kartu', minimum: shape },
  { use: 'Periode sebelumnya di grafik', text: 'tepi', background: 'latar', minimum: shape },
  { use: 'Batang utama', text: 'corong-1', background: 'kartu', minimum: shape },
  { use: 'Batang kedua', text: 'corong-2', background: 'kartu', minimum: shape },
] as const

export type ColorPair = (typeof colorPairs)[number]

function readColors(css: string): Map<string, string> {
  return new Map(
    [...css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map(([, name = '', hex = '']) => [
      name,
      hex,
    ]),
  )
}

const [lightCss = '', darkCss = ''] = tokensCss.split("[data-theme='dark']")

export const colors: Record<Theme, Map<string, string>> = {
  light: readColors(lightCss),
  dark: readColors(darkCss),
}

// From 0 to 1, as light instead of as the number in the file.
export const channels = (hex: string): [red: number, green: number, blue: number] => {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return [channel(1), channel(3), channel(5)]
}

function luminance(hex: string): number {
  const [red, green, blue] = channels(hex)
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export function contrastRatio(a: string, b: string): number {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

export function colorOf(theme: Theme, name: string): string {
  const color = colors[theme].get(name)
  if (color === undefined) throw new Error(`tokens.css has no ${theme} value for ${name}`)
  return color
}

// tinta on a card with that many percent of aksen mixed into it.
export function tintRatio(theme: Theme, percent: number): number {
  const [ink, card] = [colorOf(theme, 'aksen'), colorOf(theme, 'kartu')]
  const mixed = [1, 3, 5].map((start) => {
    const [a, b] = [ink, card].map((hex) => parseInt(hex.slice(start, start + 2), 16))
    const value = Math.round(((a ?? 0) * percent + (b ?? 0) * (100 - percent)) / 100)
    return value.toString(16).padStart(2, '0')
  })
  return contrastRatio(colorOf(theme, 'tinta'), `#${mixed.join('')}`)
}

export function pairRatio(theme: Theme, pair: ColorPair): number {
  return contrastRatio(colorOf(theme, pair.text), colorOf(theme, pair.background))
}
