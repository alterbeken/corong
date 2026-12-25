import type { ReactNode } from 'react'

const tones = {
  info: 'border-tinta',
  error: 'border-stempel text-stempel',
}

interface NoticeProps {
  tone?: keyof typeof tones
  children: ReactNode
}

export function Notice({ tone = 'info', children }: NoticeProps) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-nota max-w-sm wrap-anywhere border px-2.5 py-1.5 ${tones[tone]}`}
    >
      {children}
    </p>
  )
}
