import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { focusTitle } from '../../app/focusTitle'
import { useChangeHeaders } from '../../app/useMe'
import { Button } from '../../components/Button'
import { CheckboxField } from '../../components/CheckboxField'
import { Notice } from '../../components/Notice'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { t } from '../../lib/i18n'
import { sourcesQuery } from '../reference/queries'

const usual = ['whatsapp', 'ads', 'referral', 'website'] as const

// Somebody else was faster, which is as good.
const isThere = (error: unknown) =>
  error instanceof ApiError && error.fields.some(({ code }) => code === 'taken')

interface FirstSourcesProps {
  api: Api
  // Some of the ones that were picked are missing.
  onIncomplete: () => void
}

// A business that has just begun has no sources, and a lead needs one. The usual ones can be
// added right here instead of on another page.
export function FirstSources({ api, onIncomplete }: FirstSourcesProps) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const form = useRef<HTMLFormElement>(null)

  const add = async (picked: readonly (typeof usual)[number][]) => {
    setBusy(true)
    setProblem(undefined)
    let failure: unknown
    let added = 0
    // One after the other, because their colors go by the order they were made in.
    for (const kind of picked) {
      try {
        unwrap(
          await api.POST('/api/v1/sources', { headers, body: { name: t(`kind.${kind}`), kind } }),
        )
        added += 1
      } catch (error) {
        if (isThere(error)) added += 1
        else failure = error
      }
    }
    if (added > 0) {
      if (failure !== undefined) onIncomplete()
      // The form for the lead takes the place of this one, and the focus has to go somewhere.
      focusTitle()
      const { queryKey } = sourcesQuery(api)
      await queryClient.invalidateQueries({ queryKey })
      // They are saved, but this form stays until the page has them. Another try is fine.
      const { error } = queryClient.getQueryState(queryKey) ?? {}
      if (error != null) setProblem(failureMessage(error))
    } else if (failure !== undefined) {
      setProblem(failureMessage(failure))
    }
    setBusy(false)
  }

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        const chosen = new FormData(event.currentTarget).getAll('kind')
        const picked = usual.filter((kind) => chosen.includes(kind))
        if (picked.length > 0) void add(picked)
        else {
          setProblem(t('firstSources.none'))
          form.current?.querySelector('input')?.focus()
        }
      }}
      className="flex flex-col items-start gap-4"
    >
      <fieldset className="flex min-w-0 flex-col gap-1">
        <legend className="mb-1 text-title">{t('firstSources.title')}</legend>
        <p className="max-w-prose text-sekunder">{t('firstSources.advice')}</p>
        <div className="flex flex-col gap-y-1.5 pt-1.5 max-md:gap-y-0">
          {usual.map((kind) => (
            <CheckboxField key={kind} name="kind" value={kind} label={t(`kind.${kind}`)} />
          ))}
        </div>
      </fieldset>
      {problem !== undefined && <Notice tone="error">{problem}</Notice>}
      <Button type="submit" busy={busy}>
        {t(busy ? 'action.saving' : 'firstSources.submit')}
      </Button>
      <TextLink to="/pengaturan/sumber">{t('firstSources.others')}</TextLink>
    </form>
  )
}
