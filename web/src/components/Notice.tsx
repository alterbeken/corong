import type { ReactNode } from 'react'

const tones = {
  info: 'bg-info',
  error: 'bg-galat text-buruk',
}

interface NoticeProps {
  tone?: keyof typeof tones
  children: ReactNode
}

export function Notice({ tone = 'info', children }: NoticeProps) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`w-fit max-w-prose rounded-unsur px-4 py-2.5 wrap-anywhere ${tones[tone]}`}
    >
      {children}
    </p>
  )
}
