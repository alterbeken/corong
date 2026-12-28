import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import { TextAreaField } from '../../components/TextAreaField'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { changeFailure, failureMessage } from '../../lib/api/failureMessage'
import { countCharacters } from '../../lib/countCharacters'
import { isDemoAccount } from '../../lib/deployment'
import { t } from '../../lib/i18n'
import { leadChanged } from './queries'

// The same as in the API.
const maxNote = 1000

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404

interface AddNoteProps {
  api: Api
  leadId: string
  onAdded: () => void
}

export function AddNote({ api, leadId, onAdded }: AddNoteProps) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const isDemo = isDemoAccount(useMe().user.email)
  const field = useRef<HTMLTextAreaElement>(null)
  const [refused, setRefused] = useState<string>()

  const add = useMutation({
    mutationFn: async (text: string) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/notes', {
          headers,
          params: { path: { lead_id: leadId } },
          body: { text },
        }),
      ),
    onSuccess: async (detail) => {
      if (field.current !== null) field.current.value = ''
      onAdded()
      await leadChanged(queryClient, api, detail)
    },
    onError: async (error) => {
      const code = error instanceof ApiError ? error.fields[0]?.code : undefined
      if (code !== undefined) {
        setRefused(t(code === 'too_many_notes' ? 'note.tooMany' : 'field.invalid'))
      }
      if (isGone(error)) await queryClient.invalidateQueries({ queryKey: ['leads'] })
    },
  })

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (add.isPending) return
        const text = field.current?.value.trim() ?? ''
        let problem: string | undefined
        if (text === '') problem = t('field.required')
        else if (countCharacters(text) > maxNote) problem = t('note.tooLong')
        setRefused(problem)
        if (problem === undefined) add.mutate(text)
        else field.current?.focus()
      }}
      className="flex max-w-prose flex-col gap-3"
    >
      <TextAreaField
        ref={field}
        wide
        label={t('note.label')}
        error={refused}
        disabled={isDemo}
        placeholder={isDemo ? t('demo.fieldOff') : undefined}
        readOnly={add.isPending}
      />
      {add.error !== null && refused === undefined && (
        <Notice tone="error">{changeFailure(add.error)}</Notice>
      )}
      <div>
        <Button type="submit" variant="secondary" disabled={isDemo} busy={add.isPending}>
          {t(add.isPending ? 'action.saving' : 'note.save')}
        </Button>
      </div>
    </form>
  )
}

interface DeleteNoteProps {
  api: Api
  leadId: string
  noteId: string
  // The button is gone then, so something else has to take the focus.
  onDeleted: () => void
}

export function DeleteNote({ api, leadId, noteId, onDeleted }: DeleteNoteProps) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE('/api/v1/leads/{lead_id}/notes/{note_id}', {
          headers,
          params: { path: { lead_id: leadId, note_id: noteId } },
        }),
      ),
    onSuccess: async (detail) => {
      await leadChanged(queryClient, api, detail)
      onDeleted()
    },
    onError: async (error) => {
      setAsking(false)
      // Somebody else was faster.
      if (isGone(error)) {
        await queryClient.invalidateQueries({ queryKey: ['leads'] })
        onDeleted()
      }
    },
  })

  return (
    <div className="flex flex-col items-start gap-2 text-body text-tinta">
      <div className="-ml-4 text-label">
        <Button
          variant="text"
          busy={asking}
          onClick={() => {
            remove.reset()
            setAsking(true)
          }}
        >
          {t('note.delete')}
        </Button>
      </div>
      {remove.error !== null && <Notice tone="error">{failureMessage(remove.error)}</Notice>}
      {asking && (
        <Confirm
          tone="danger"
          question={t('note.deleteQuestion')}
          action={t(remove.isPending ? 'lead.deleting' : 'note.delete')}
          cancel={t('action.cancel')}
          busy={remove.isPending}
          onConfirm={() => {
            remove.mutate()
          }}
          onCancel={() => {
            setAsking(false)
          }}
        >
          <p>{t('note.deleteWarning')}</p>
        </Confirm>
      )}
    </div>
  )
}
