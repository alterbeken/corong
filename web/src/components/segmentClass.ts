// A few choices in one box, of which one is on: the period, the sections of the settings.
export const segmentsClass = 'flex w-fit max-w-full flex-wrap gap-1 rounded-unsur p-1'

export const segmentClass = (on: boolean) =>
  `inline-flex min-h-8 cursor-pointer items-center rounded-dalam px-3 py-1 transition-colors max-md:min-h-11 max-sm:px-2.5 ${on ? 'bg-aksen font-semibold text-kartu' : 'text-sekunder hover:bg-lembut'}`
