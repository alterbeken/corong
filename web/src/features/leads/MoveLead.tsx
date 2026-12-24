import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { amountField, parseAmount } from './amount'
import { leadQuery, type Lead } from './queries'
import { nextStages, type Stage } from './stages'

const schema = z.object({
  stage: z.string().min(1, { error: () => t('field.pickOne') }),
  value_idr: amountField,
})

interface Move {
  stage: Stage
  value: number | undefined
}

export function MoveLead({ api, lead }: { api: Api; lead: Lead }) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<Move>()
  const next = nextStages(lead.stage)
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { stage: '', value_idr: '' },
  })
  const { errors } = formState

  const move = useMutation({
    mutationFn: async ({ stage, value }: Move) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/events', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: { stage, value_idr: value },
        }),
      ),
    onSuccess: async (detail) => {
      queryClient.setQueryData(leadQuery(api, lead.id).queryKey, detail)
      reset()
      // Lists and reports. The answer already was the new detail.
      await queryClient.invalidateQueries({
        queryKey: ['leads'],
        predicate: ({ queryKey }) => queryKey[1] !== 'detail',
      })
    },
    onError: async (error) => {
      // Someone else moved or deleted it. What the page shows is out of date.
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        reset()
        await queryClient.invalidateQueries({ queryKey: ['leads'] })
      }
    },
    onSettled: () => {
      setAsking(undefined)
    },
  })
  // The form may be gone by now, and the button that had the focus with it.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (move.isSuccess) title.current?.focus()
  }, [move.isSuccess])
  const conflict = move.error instanceof ApiError && move.error.status === 409

  return (
    <section className="flex flex-col gap-4">
      <h2 ref={title} tabIndex={-1} className="text-title font-semibold">
        {t('lead.move')}
      </h2>
      {move.isSuccess && (
        <Notice>{t('lead.moved', { to: t(`stage.${move.data.lead.stage}`) })}</Notice>
      )}
      {move.error !== null && (
        <Notice tone="error">
          {conflict ? t('lead.moveConflict') : failureMessage(move.error)}
        </Notice>
      )}
      {next.length === 0 ? (
        <p>{t('lead.final')}</p>
      ) : (
        <form
          noValidate
          onSubmit={(event) =>
            void handleSubmit(({ stage, value_idr: value }) => {
              const chosen = next.find((candidate) => candidate === stage)
              if (chosen === undefined) return
              move.reset()
              setAsking({ stage: chosen, value: parseAmount(value) })
            })(event)
          }
          className="flex flex-col gap-4"
        >
          {/* What was asked about must not change while the question is open. */}
          <fieldset
            disabled={asking !== undefined}
            className="grid max-w-2xl min-w-0 items-start gap-4 sm:grid-cols-2"
          >
            <SelectField
              label={t('lead.moveTo')}
              placeholder={t('lead.pickStage')}
              options={next.map((stage) => ({ value: stage, label: t(`stage.${stage}`) }))}
              error={errors.stage?.message}
              {...register('stage')}
            />
            <TextField
              label={t('lead.moveValue')}
              hint={t('lead.moveValueHint')}
              inputMode="numeric"
              autoComplete="off"
              error={errors.value_idr?.message}
              {...register('value_idr')}
            />
          </fieldset>
          <div>
            <Button type="submit" busy={asking !== undefined}>
              {t('lead.moveSubmit')}
            </Button>
          </div>
        </form>
      )}
      {asking !== undefined && (
        <Confirm
          question={t('lead.moveQuestion', {
            from: t(`stage.${lead.stage}`),
            to: t(`stage.${asking.stage}`),
          })}
          action={
            move.isPending
              ? t('lead.moving')
              : t('lead.moveConfirm', { to: t(`stage.${asking.stage}`) })
          }
          cancel={t('action.cancel')}
          busy={move.isPending}
          onConfirm={() => {
            move.mutate(asking)
          }}
          onCancel={() => {
            setAsking(undefined)
          }}
        >
          <p>{t('lead.moveWarning')}</p>
        </Confirm>
      )}
    </section>
  )
}
