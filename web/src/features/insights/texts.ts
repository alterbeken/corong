import { formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { winRate, type Insight } from './rules'

export const headline = ({ about, name = '', group, rest }: Insight) =>
  t(`insights.${about}.${winRate(group) > winRate(rest) ? 'more' : 'less'}`, { name })

export const numbers = ({ about, group, rest }: Insight) =>
  t(`insights.${about}`, {
    rate: formatPercent(winRate(group)),
    rest: formatPercent(winRate(rest)),
  })

// Where the sentence with the numbers is. The names after the # are in links people keep.
export const places = {
  source: { pathname: '/asal-prospek', id: 'sumber-menonjol' },
  partner: { pathname: '/asal-prospek', id: 'mitra-menonjol' },
  wait: { pathname: '/respons', id: 'waktu-menonjol' },
} as const
