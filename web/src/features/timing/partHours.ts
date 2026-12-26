import { formatHour } from '../../lib/format'
import type { Part } from './arrivals'

// For example 11.00–14.59.
export const partHours = ({ first, last }: Part) =>
  `${formatHour(first)}\u2013${formatHour(last).replace(/00$/, '59')}`
