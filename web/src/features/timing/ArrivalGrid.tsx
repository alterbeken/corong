import { formatAverage, formatHour, formatNumber, formatWeekday } from '../../lib/format'
import { t } from '../../lib/i18n'
import { hours, levelOf, levels, rangeOf, weekdays, type Arrivals } from './arrivals'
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
            <li key={level} className={`px-2 py-0.5 ${shades[level]}`}>
              {from === to ? from : `${from ?? ''}\u2013${to ?? ''}`}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const cell = 'h-6 px-0.5 text-center font-stretch-semi-condensed'

// A week as in a calendar, days across and hours down, so it fits on a phone. Every
// cell has its number, the shade only makes the busy ones easy to find.
export function ArrivalGrid({ arrivals }: { arrivals: Arrivals }) {
  const { at, highest, inHour, onDay, perDay, times, total, uneven } = arrivals
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Key highest={highest} />
      {uneven && <p className="max-w-prose text-label text-karbon">{t('timing.uneven')}</p>}
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-label tabular-nums">
        <caption className="sr-only">{t('timing.tableCaption')}</caption>
        <colgroup>
          <col className="w-15 sm:w-24" />
        </colgroup>
        <thead>
          <tr className="text-karbon">
            <th scope="col" className="text-left font-normal">
              {t('timing.hour')}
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
          {hours.map((hour) => (
            <tr key={hour}>
              <th scope="row" className="text-left font-normal">
                {formatHour(hour)}
              </th>
              {weekdays.map((weekday) => {
                const leads = at(weekday, hour)
                return (
                  <td key={weekday} className={`${cell} ${shades[levelOf(leads, highest)]}`}>
                    {times(weekday, hour) === 0 ? '\u2013' : formatNumber(leads)}
                  </td>
                )
              })}
              <td className={`${cell} max-sm:hidden`}>{formatNumber(inHour(hour))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold *:bg-rangkap">
            <th scope="row" className="h-7 text-left">
              {t('timing.all')}
            </th>
            {weekdays.map((weekday) => (
              // Totals of a year have four digits, and a phone little space for them.
              <td key={weekday} className={`${cell} max-sm:font-stretch-condensed`}>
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
    </div>
  )
}
