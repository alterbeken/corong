import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { CheckboxField } from '../../components/CheckboxField'
import { Confirm } from '../../components/Confirm'
import { CopyBlock } from '../../components/CopyBlock'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { ApiError, refusal, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import type { components } from '../../lib/api/schema.gen'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { formatDate } from '../../lib/format'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { sourcesQuery } from '../reference/queries'
import { curlExample } from './curl'
import { apiKeysQuery, type ApiKey } from './queries'
import { SettingsPage } from './SettingsPage'

type CreatedKey = components['schemas']['ApiKeyCreated']

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .max(80, { error: () => t('field.tooLong') }),
  require_signature: z.boolean(),
})

type Values = z.infer<typeof schema>

function KeyForm({ api, onCreated }: { api: Api; onCreated: (created: CreatedKey) => void }) {
  const headers = useChangeHeaders()
  const { register, handleSubmit, setError, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', require_signature: false },
  })
  const { errors, isSubmitting } = formState

  async function submit(body: Values) {
    try {
      onCreated(unwrap(await api.POST('/api/v1/org/api-keys', { headers, body })))
    } catch (error) {
      if (showFieldErrors(error, ['name'], setError)) return
      const full = error instanceof ApiError && error.status === 409
      setError('root.server', { message: full ? t('apiKeys.limit') : failureMessage(error) })
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-4"
    >
      <h2 className="text-title">{t('apiKeys.new')}</h2>
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <TextField
        label={t('apiKeys.name')}
        autoComplete="off"
        hint={t('apiKeys.nameHint')}
        error={errors.name?.message}
        {...register('name')}
      />
      <CheckboxField
        label={t('apiKeys.requireSignature')}
        hint={t('apiKeys.requireSignatureHint')}
        {...register('require_signature')}
      />
      <div>
        <Button type="submit" busy={isSubmitting}>
          {t(isSubmitting ? 'apiKeys.creating' : 'apiKeys.new')}
        </Button>
      </div>
    </form>
  )
}

// The only time anyone sees the key. It is kept in this component and nowhere
// else, so leaving the page forgets it.
function NewKey({ created, onDone }: { created: CreatedKey; onDone: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus()
  }, [])
  return (
    <Card>
      <h2 ref={title} tabIndex={-1} className="text-title">
        {t('apiKeys.createdTitle', { name: created.api_key.name })}
      </h2>
      <p className="max-w-prose">{t('apiKeys.onlyOnce')}</p>
      <CopyBlock label={t('apiKeys.key')} text={created.key} />
      {created.api_key.require_signature && (
        <CopyBlock label={t('apiKeys.secret')} text={created.signing_secret} />
      )}
      <div>
        <Button onClick={onDone}>{t('apiKeys.done')}</Button>
      </div>
    </Card>
  )
}

function Example({ api, created }: { api: Api; created: CreatedKey | undefined }) {
  const { data: sources } = useQuery(sourcesQuery(api))
  const source = sources?.[0]?.name
  return (
    <Card as="div">
      <details>
        <summary className="w-fit cursor-pointer rounded-titik text-title max-md:min-h-11 max-md:py-2.5">
          {t('apiKeys.example')}
        </summary>
        <div className="flex flex-col gap-4 pt-3">
          <p className="max-w-prose">
            {t('apiKeys.exampleIntro')} {created === undefined && t('apiKeys.exampleKey')}
          </p>
          {sources?.length === 0 && (
            <div className="flex flex-col items-start gap-2">
              <p>{t('apiKeys.exampleNoSource')}</p>
              <TextLink to="/pengaturan/sumber">{t('newLead.openSources')}</TextLink>
            </div>
          )}
          <CopyBlock
            label={t('apiKeys.exampleCopy')}
            text={curlExample({
              origin: window.location.origin,
              key: created?.key ?? 'API_KEY_ANDA',
              source: source ?? 'WhatsApp',
              secret:
                created?.api_key.require_signature === true ? created.signing_secret : undefined,
            })}
          />
        </div>
      </details>
    </Card>
  )
}

function RevokeKey({
  api,
  apiKey,
  onDone,
  onCancel,
}: {
  api: Api
  apiKey: ApiKey
  onDone: () => Promise<void>
  onCancel: () => void
}) {
  const headers = useChangeHeaders()
  const revoke = useMutation({
    mutationFn: async () => {
      const { response, error } = await api.DELETE('/api/v1/org/api-keys/{api_key_id}', {
        headers,
        params: { path: { api_key_id: apiKey.id } },
      })
      // Revoked by someone else is what was asked for.
      if (!response.ok && response.status !== 404) throw refusal(response, error)
    },
    onSuccess: onDone,
  })
  return (
    <div className="flex flex-col gap-4">
      {revoke.error !== null && <Notice tone="error">{failureMessage(revoke.error)}</Notice>}
      <Confirm
        tone="danger"
        question={t('apiKeys.revokeQuestion', { name: apiKey.name })}
        action={t(revoke.isPending ? 'invites.revoking' : 'invites.revoke')}
        cancel={t('action.cancel')}
        busy={revoke.isPending}
        onConfirm={() => {
          revoke.mutate()
        }}
        onCancel={onCancel}
      >
        <p>{t('apiKeys.revokeWarning')}</p>
      </Confirm>
    </div>
  )
}

function KeyList({ api, keys }: { api: Api; keys: ApiKey[] }) {
  const { timezone } = useMe().organization
  const queryClient = useQueryClient()
  const [revoking, setRevoking] = useState<ApiKey>()
  const [done, setDone] = useState<string>()
  const title = useRef<HTMLHeadingElement>(null)

  const columns: Column<ApiKey>[] = [
    {
      header: t('apiKeys.name'),
      cell: ({ name }) => <span className="wrap-anywhere">{name}</span>,
    },
    { header: t('apiKeys.prefix'), cell: ({ prefix }) => prefix },
    {
      header: t('apiKeys.signature'),
      cell: ({ require_signature: required }) =>
        t(required ? 'apiKeys.signatureRequired' : 'apiKeys.signatureOptional'),
    },
    {
      header: t('apiKeys.created'),
      numeric: true,
      cell: ({ created_at: createdAt }) => formatDate(createdAt, timezone),
    },
    {
      header: t('apiKeys.lastUsed'),
      numeric: true,
      cell: ({ last_used_at: usedAt }) =>
        usedAt === null ? (
          <span className="text-redup">{t('apiKeys.neverUsed')}</span>
        ) : (
          formatDate(usedAt, timezone)
        ),
    },
    {
      header: t('members.actions'),
      cell: (key) =>
        key.revoked_at === null ? (
          <Button
            variant="secondary"
            aria-label={`${t('invites.revoke')} ${key.name}`}
            onClick={() => {
              setDone(undefined)
              setRevoking(key)
            }}
          >
            {t('invites.revoke')}
          </Button>
        ) : (
          <span className="text-redup">
            {t('apiKeys.revokedAt', { date: formatDate(key.revoked_at, timezone) })}
          </span>
        ),
    },
  ]

  return (
    <Card>
      <h2 ref={title} tabIndex={-1} className="sr-only">
        {t('apiKeys.caption')}
      </h2>
      {keys.length === 0 ? (
        <EmptyState title={t('apiKeys.empty')}>
          <p>{t('apiKeys.emptyAdvice')}</p>
        </EmptyState>
      ) : (
        <Table
          caption={t('apiKeys.caption')}
          columns={columns}
          rows={keys}
          rowKey={({ id }) => id}
        />
      )}
      {done !== undefined && <Notice>{done}</Notice>}
      {revoking !== undefined && (
        <RevokeKey
          key={revoking.id}
          api={api}
          apiKey={revoking}
          onDone={async () => {
            await queryClient.invalidateQueries({ queryKey: apiKeysQuery(api).queryKey })
            // Its button is gone.
            title.current?.focus()
            setDone(t('apiKeys.revoked', { name: revoking.name }))
            setRevoking(undefined)
          }}
          onCancel={() => {
            setRevoking(undefined)
          }}
        />
      )}
    </Card>
  )
}

export function ApiKeys({ api }: { api: Api }) {
  const queryClient = useQueryClient()
  const query = useQuery({ ...apiKeysQuery(api), enabled: useMe().role !== 'viewer' })
  const [created, setCreated] = useState<CreatedKey>()
  const form = useRef<HTMLDivElement>(null)

  return (
    <SettingsPage title={t('apiKeys.title')} about={t('apiKeys.intro')} errors={[query.error]}>
      {query.data === undefined ? (
        <Card as="div">
          <QueryFallback query={query} loading={t('apiKeys.loading')} />
        </Card>
      ) : (
        <>
          <KeyList api={api} keys={query.data} />
          {created === undefined ? (
            <div ref={form}>
              <Card as="div">
                <KeyForm
                  api={api}
                  onCreated={(key) => {
                    setCreated(key)
                    void queryClient.invalidateQueries({ queryKey: apiKeysQuery(api).queryKey })
                  }}
                />
              </Card>
            </div>
          ) : (
            <NewKey
              created={created}
              onDone={() => {
                setCreated(undefined)
                // The form is there after the next render.
                requestAnimationFrame(() => form.current?.querySelector('input')?.focus())
              }}
            />
          )}
          <Example api={api} created={created} />
        </>
      )}
    </SettingsPage>
  )
}
