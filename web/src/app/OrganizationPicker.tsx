import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useNavigate } from 'react-router'

import { Button } from '../components/Button'
import { Notice } from '../components/Notice'
import type { Api } from '../lib/api/client'
import { ApiError, unwrap } from '../lib/api/errors'
import { failureMessage } from '../lib/api/failureMessage'
import type { Session } from '../lib/api/session'
import { t } from '../lib/i18n'

const organizationsQuery = (api: Api) =>
  queryOptions({
    queryKey: ['organizations'],
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/api/v1/me/organizations', { signal })).items,
  })

interface OrganizationPickerProps {
  api: Api
  session: Session
  sessionId: string | undefined
  // The one the page shows.
  organizationId: string
}

// Only there for people with more than one organization.
export function OrganizationPicker({
  api,
  session,
  sessionId,
  organizationId,
}: OrganizationPickerProps) {
  const { data = [] } = useQuery(organizationsQuery(api))
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const listId = useId()

  const go = useMutation({
    mutationFn: async (id: string) => {
      await session.switchTo(id, sessionId)
      // The page that is open may be about something only the old one has.
      await navigate('/')
    },
  })

  const others = data.filter(({ id }) => id !== organizationId)
  if (others.length === 0) return null

  return (
    <div className="flex flex-col items-start gap-2 px-3.5">
      <Button
        variant="secondary"
        busy={go.isPending}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          setOpen(!open)
        }}
      >
        {t(go.isPending ? 'organizations.switching' : 'organizations.switch')}
      </Button>
      {go.error !== null && (
        <Notice tone="error">
          {go.error instanceof ApiError && go.error.status === 404
            ? t('organizations.gone')
            : failureMessage(go.error)}
        </Notice>
      )}
      <ul
        id={listId}
        hidden={!open}
        aria-label={t('organizations.list')}
        className="w-full rounded-unsur bg-kartu p-1"
      >
        {others.map(({ id, name, role }) => (
          <li key={id}>
            <button
              type="button"
              aria-disabled={go.isPending || undefined}
              onClick={() => {
                if (!go.isPending) go.mutate(id)
              }}
              className="flex min-h-10 w-full cursor-pointer flex-col justify-center rounded-dalam px-3 py-1.5 text-left hover:underline hover:underline-offset-2 max-md:min-h-11"
            >
              <span className="font-semibold wrap-anywhere">{name}</span>
              <span className="text-label text-redup">{t(`role.${role}`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
