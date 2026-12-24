import tokensCss from './tokens.css?raw'

export type Theme = 'light' | 'dark'

// Text needs 4.5:1 and control borders 3:1 (WCAG 2.2, 1.4.3 and 1.4.11).
// karbon on rangkap is missing on purpose: it only reaches 3.9:1, so result
// rows use tinta for everything that isn't better or worse.
export const colorPairs = [
  { use: 'Teks utama', text: 'tinta', background: 'kertas', minimum: 4.5 },
  { use: 'Teks sekunder', text: 'karbon', background: 'kertas', minimum: 4.5 },
  { use: 'Teks memburuk dan galat', text: 'stempel', background: 'kertas', minimum: 4.5 },
  { use: 'Teks membaik', text: 'lunas', background: 'kertas', minimum: 4.5 },
  { use: 'Teks tombol utama', text: 'kertas', background: 'tinta', minimum: 4.5 },
  { use: 'Teks baris hasil', text: 'tinta', background: 'rangkap', minimum: 4.5 },
  { use: 'Memburuk di baris hasil', text: 'stempel', background: 'rangkap', minimum: 4.5 },
  { use: 'Membaik di baris hasil', text: 'lunas', background: 'rangkap', minimum: 4.5 },
  { use: 'Garis tepi input dan garis tabel', text: 'karbon', background: 'kertas', minimum: 3 },
] as const

export type ColorPair = (typeof colorPairs)[number]

function readColors(css: string): Map<string, string> {
  return new Map(
    [...css.matchAll(/--color-([a-z]+):\s*(#[0-9a-f]{6})/g)].map(([, name = '', hex = '']) => [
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

function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

export function contrastRatio(a: string, b: string): number {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function colorOf(theme: Theme, name: string): string {
  const color = colors[theme].get(name)
  if (color === undefined) throw new Error(`tokens.css has no ${theme} value for ${name}`)
  return color
}

// tinta on a background with that many percent of it mixed into kertas.
export function tintRatio(theme: Theme, percent: number): number {
  const [ink, paper] = [colorOf(theme, 'tinta'), colorOf(theme, 'kertas')]
  const mixed = [1, 3, 5].map((start) => {
    const [a, b] = [ink, paper].map((hex) => parseInt(hex.slice(start, start + 2), 16))
    const value = Math.round(((a ?? 0) * percent + (b ?? 0) * (100 - percent)) / 100)
    return value.toString(16).padStart(2, '0')
  })
  return contrastRatio(ink, `#${mixed.join('')}`)
}

export function pairRatio(theme: Theme, pair: ColorPair): number {
  return contrastRatio(colorOf(theme, pair.text), colorOf(theme, pair.background))
}
