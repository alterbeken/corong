import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Confirm } from '../../components/Confirm'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { ApiError, refusal, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { formatDateTime } from '../../lib/format'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { invitesQuery, rolesFor, type Invite } from './queries'

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .pipe(z.email({ error: () => t('field.invalidEmail') })),
  role: z.string().min(1, { error: () => t('field.pickOne') }),
})

type Values = z.infer<typeof schema>

interface InviteFormProps {
  api: Api
  onSend: () => void
  onSent: (email: string) => Promise<void>
  onFailed: () => Promise<void>
}

function InviteForm({ api, onSend, onSent, onFailed }: InviteFormProps) {
  const headers = useChangeHeaders()
  const roles = rolesFor(useMe().role)
  const { register, handleSubmit, setError, reset, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', role: '' },
  })
  const { errors, isSubmitting } = formState

  async function submit({ email, role: chosen }: Values) {
    const role = roles.find((value) => value === chosen)
    if (role === undefined) return
    onSend()
    try {
      const invite = unwrap(
        await api.POST('/api/v1/org/invites', { headers, body: { email, role } }),
      )
      await onSent(invite.email)
      reset()
    } catch (error) {
      if (showFieldErrors(error, ['email', 'role'], setError)) return
      // A busy server says when to come back. This one has no mail server.
      const notSent =
        error instanceof ApiError && error.status === 503 && error.retryAfter === undefined
      const noMail = error instanceof ApiError && error.status === 409
      let message = failureMessage(error)
      if (notSent) message = t('invites.notSent')
      if (noMail) message = t('invites.noMail')
      setError('root.server', { message })
      await onFailed()
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-4"
    >
      <h3 className="font-semibold">{t('invites.new')}</h3>
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <div className="grid max-w-2xl items-start gap-4 sm:grid-cols-2">
        <TextField
          label={t('field.email')}
          type="email"
          autoComplete="off"
          hint={t('invites.emailHint')}
          error={errors.email?.message}
          {...register('email')}
        />
        <SelectField
          label={t('members.role')}
          placeholder={t('invites.pickRole')}
          hint={t('members.roleHint')}
          options={roles.map((value) => ({ value, label: t(`role.${value}`) }))}
          error={errors.role?.message}
          {...register('role')}
        />
      </div>
      <div>
        <Button type="submit" busy={isSubmitting}>
          {t(isSubmitting ? 'invites.sending' : 'invites.submit')}
        </Button>
      </div>
    </form>
  )
}

interface RevokeInviteProps {
  api: Api
  invite: Invite
  onDone: () => Promise<void>
  onCancel: () => void
}

function RevokeInvite({ api, invite, onDone, onCancel }: RevokeInviteProps) {
  const headers = useChangeHeaders()
  const revoke = useMutation({
    mutationFn: async () => {
      const { response, error } = await api.DELETE('/api/v1/org/invites/{invite_id}', {
        headers,
        params: { path: { invite_id: invite.id } },
      })
      if (!response.ok) throw refusal(response, error)
    },
    onSuccess: onDone,
  })

  return (
    <div className="flex flex-col gap-4">
      {revoke.error !== null && (
        <Notice tone="error">
          {revoke.error instanceof ApiError && revoke.error.status === 404
            ? t('invites.gone')
            : failureMessage(revoke.error)}
        </Notice>
      )}
      <Confirm
        tone="danger"
        question={t('invites.revokeQuestion', { email: invite.email })}
        action={t(revoke.isPending ? 'invites.revoking' : 'invites.revoke')}
        cancel={t('action.cancel')}
        busy={revoke.isPending}
        onConfirm={() => {
          revoke.mutate()
        }}
        onCancel={onCancel}
      >
        <p>{t('invites.revokeWarning')}</p>
      </Confirm>
    </div>
  )
}

function InviteList({ api, invites }: { api: Api; invites: Invite[] }) {
  const { role, organization } = useMe()
  const [openedAt] = useState(() => Date.now())
  const queryClient = useQueryClient()
  const [revoking, setRevoking] = useState<Invite>()
  const [done, setDone] = useState<string>()
  const title = useRef<HTMLHeadingElement>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: invitesQuery(api).queryKey })

  const columns: Column<Invite>[] = [
    {
      header: t('field.email'),
      cell: ({ email }) => <span className="min-w-0 wrap-anywhere">{email}</span>,
    },
    { header: t('members.role'), cell: (invite) => t(`role.${invite.role}`) },
    {
      header: t('invites.sender'),
      // Only a name longer than the column may break inside a word.
      cell: ({ invited_by: sender }) => (
        <span className="max-sm:wrap-anywhere sm:block sm:max-w-60 sm:wrap-break-word">
          {sender.name}
        </span>
      ),
    },
    {
      header: t('invites.expires'),
      cell: ({ expires_at: expiresAt }) => {
        const time = formatDateTime(expiresAt, organization.timezone)
        return Date.parse(expiresAt) > openedAt ? time : t('invites.expired', { time })
      },
    },
    {
      header: t('members.actions'),
      cell: (invite) =>
        rolesFor(role).includes(invite.role) && (
          <Button
            variant="secondary"
            aria-label={`${t('invites.revoke')} ${invite.email}`}
            onClick={() => {
              setDone(undefined)
              setRevoking(invite)
            }}
          >
            {t('invites.revoke')}
          </Button>
        ),
    },
  ]

  return (
    <>
      <h2 ref={title} tabIndex={-1} className="text-title font-semibold">
        {t('invites.title')}
      </h2>
      {invites.length === 0 ? (
        <EmptyState title={t('invites.empty')}>
          <p>{t('invites.emptyAdvice')}</p>
        </EmptyState>
      ) : (
        <Table
          caption={t('invites.caption')}
          columns={columns}
          rows={invites}
          rowKey={(invite) => invite.id}
        />
      )}
      {done !== undefined && <Notice>{done}</Notice>}
      {revoking !== undefined && (
        <RevokeInvite
          key={revoking.id}
          api={api}
          invite={revoking}
          onDone={async () => {
            await refresh()
            // Its button is gone.
            title.current?.focus()
            setDone(t('invites.revoked', { email: revoking.email }))
            setRevoking(undefined)
          }}
          onCancel={() => {
            setRevoking(undefined)
          }}
        />
      )}
      <InviteForm
        api={api}
        onSend={() => {
          setDone(undefined)
          setRevoking(undefined)
        }}
        // Without an answer nobody knows whether there is a new one.
        onFailed={refresh}
        onSent={async (email) => {
          await refresh()
          setDone(t('invites.sent', { email }))
        }}
      />
    </>
  )
}

export function Invites({ api, query }: { api: Api; query: UseQueryResult<Invite[]> }) {
  return (
    <section className="flex flex-col gap-5">
      {query.data === undefined ? (
        <>
          <h2 className="text-title font-semibold">{t('invites.title')}</h2>
          <QueryFallback query={query} loading={t('invites.loading')} />
        </>
      ) : (
        <InviteList api={api} invites={query.data} />
      )}
    </section>
  )
}
