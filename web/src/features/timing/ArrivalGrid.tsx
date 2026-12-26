import { formatAverage, formatNumber, formatWeekday } from '../../lib/format'
import { t } from '../../lib/i18n'
import { levelOf, levels, parts, rangeOf, weekdays, type Arrivals } from './arrivals'
import { partHours } from './partHours'
import { shades } from './shades'

function Key({ highest }: { highest: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label">
      <span id="arrivals-key">{t('timing.key')}</span>
      <ul aria-labelledby="arrivals-key" className="flex flex-wrap gap-0.5 tabular-nums">
        {([0, ...levels] as const).map((level) => {
          const range = rangeOf(level, highest)
          if (range === undefined) return null
          const [from, to] = range.map(formatNumber)
          return (
            <li key={level} className={`rounded-titik px-2 py-0.5 ${shades[level]}`}>
              {from === to ? from : `${from ?? ''}\u2013${to ?? ''}`}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const cell = 'h-6 rounded-titik px-0.5 text-center'

// A week as in a calendar, days across and the day down, so it fits on a phone. Every
// cell has its number, the shade only makes the full ones easy to find. The hours are in
// the table.
export function ArrivalGrid({ arrivals }: { arrivals: Arrivals }) {
  const { inPart, onDay, perDay, times, total, uneven } = arrivals
  const highest = Math.max(
    ...parts.flatMap((part) => weekdays.map((weekday) => inPart(part, weekday))),
  )
  // Seven numbers of five digits do not fit next to each other on a phone.
  const wide = weekdays.some((weekday) => onDay(weekday) >= 10_000)
  const table = (
    <table
      className={`w-full table-fixed border-separate border-spacing-0.5 text-label tabular-nums ${wide ? 'max-sm:min-w-lg' : ''}`}
    >
      <caption className="sr-only">{t('timing.partCaption')}</caption>
      <colgroup>
        <col className="w-15 sm:w-28" />
      </colgroup>
      <thead>
        <tr className="text-redup">
          <th scope="col" className="text-left font-normal">
            {t('timing.part')}
          </th>
          {weekdays.map((weekday) => (
            <th key={weekday} scope="col" className="font-normal">
              <span aria-hidden="true">{formatWeekday(weekday, 'short')}</span>
              <span className="sr-only">{formatWeekday(weekday, 'long')}</span>
            </th>
          ))}
          <th scope="col" className="font-normal max-sm:hidden">
            {t('timing.all')}
          </th>
        </tr>
      </thead>
      <tbody>
        {parts.map((part) => (
          <tr key={part.name}>
            <th scope="row" className="h-14 text-left font-normal">
              <span className="block font-semibold">{t(`timing.part.${part.name}`)}</span>{' '}
              <span className="text-redup">{partHours(part)}</span>
            </th>
            {weekdays.map((weekday) => {
              const leads = inPart(part, weekday)
              return (
                <td
                  key={weekday}
                  className={`rounded-dalam px-0.5 text-center sm:text-body ${shades[levelOf(leads, highest)]}`}
                >
                  {times(weekday, part.first) === 0 ? '\u2013' : formatNumber(leads)}
                </td>
              )
            })}
            <td className="px-0.5 text-center max-sm:hidden sm:text-body">
              {formatNumber(inPart(part))}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold *:bg-lembut">
          <th scope="row" className="h-7 rounded-titik px-1 text-left">
            {t('timing.all')}
          </th>
          {weekdays.map((weekday) => (
            // Totals of a year have four digits, and a phone little space for them.
            <td key={weekday} className={cell}>
              {times(weekday) === 0 ? '\u2013' : formatNumber(onDay(weekday))}
            </td>
          ))}
          <td className={`${cell} max-sm:hidden`}>{formatNumber(total)}</td>
        </tr>
        <tr>
          <th scope="row" className="text-left font-normal">
            {t('timing.perDay')}
          </th>
          {weekdays.map((weekday) => {
            const average = perDay(weekday)
            return (
              <td key={weekday} className={cell}>
                {average === null ? '\u2013' : formatAverage(average)}
              </td>
            )
          })}
          <td className="max-sm:hidden" />
        </tr>
      </tfoot>
    </table>
  )
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Key highest={highest} />
      {uneven && <p className="max-w-prose text-label text-redup">{t('timing.uneven')}</p>}
      {wide ? (
        <>
          <p className="text-label text-redup sm:hidden">{t('timing.scrollDays')}</p>
          <div
            role="region"
            aria-label={t('timing.partCaption')}
            // Otherwise only a finger or a mouse can scroll it.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="relative overflow-x-auto"
          >
            {table}
          </div>
        </>
      ) : (
        table
      )}
    </div>
  )
}
