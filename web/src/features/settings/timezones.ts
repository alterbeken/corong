import { t } from '../../lib/i18n'

// What people in Indonesia call their timezones.
export const indonesianZones = () => [
  { value: 'Asia/Jakarta', label: t('settings.wib') },
  { value: 'Asia/Pontianak', label: t('settings.wibWest') },
  { value: 'Asia/Makassar', label: t('settings.wita') },
  { value: 'Asia/Jayapura', label: t('settings.wit') },
]

export const timezoneName = (zone: string) =>
  indonesianZones().find(({ value }) => value === zone)?.label ?? zone.replaceAll('_', ' ')
