import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import type { Api } from '../../lib/api/client'
import { ApiError, refusal, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatDate } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Invites } from './Invites'
import { invitesQuery, membersQuery, rolesFor, type Member } from './queries'
import { SettingsPage } from './SettingsPage'

function memberFailure(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return t('members.lastOwner')
  if (error instanceof ApiError && error.status === 404) return t('members.gone')
  return failureMessage(error)
}

interface ActionProps {
  api: Api
  member: Member
  onDone: (message: string) => Promise<void>
  onCancel: () => void
}

function RoleForm({ api, member, onDone, onCancel }: ActionProps) {
  const { role: ownRole } = useMe()
  const headers = useChangeHeaders()
  const [role, setRole] = useState(member.role)
  const box = useRef<HTMLFormElement>(null)
  // Below the list, like the forms of sources and partners.
  useEffect(() => {
    const opener = document.activeElement
    box.current?.querySelector('select')?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH('/api/v1/org/members/{member_id}', {
          headers,
          params: { path: { member_id: member.user.id } },
          body: { role },
        }),
      ),
    onSuccess: (saved) =>
      onDone(
        t('members.roleSaved', { name: saved.user.display_name, role: t(`role.${saved.role}`) }),
      ),
  })

  return (
    <form
      ref={box}
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate()
      }}
    >
      <h3 className="font-semibold">
        {t('members.changeRoleOf', { name: member.user.display_name })}
      </h3>
      {save.error !== null && <Notice tone="error">{memberFailure(save.error)}</Notice>}
      <SelectField
        label={t('members.newRole')}
        hint={t('members.roleHint')}
        options={rolesFor(ownRole).map((value) => ({ value, label: t(`role.${value}`) }))}
        value={role}
        onChange={(event) => {
          const chosen = rolesFor(ownRole).find((value) => value === event.target.value)
          if (chosen !== undefined) setRole(chosen)
        }}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={save.isPending}>
          {t(save.isPending ? 'action.saving' : 'action.save')}
        </Button>
        <Button variant="secondary" disabled={save.isPending} onClick={onCancel}>
          {t('action.cancel')}
        </Button>
      </div>
    </form>
  )
}

function RemoveMember({ api, member, onDone, onCancel }: ActionProps) {
  const { organization } = useMe()
  const headers = useChangeHeaders()
  const name = member.user.display_name
  const remove = useMutation({
    mutationFn: async () => {
      const { response, error } = await api.DELETE('/api/v1/org/members/{member_id}', {
        headers,
        params: { path: { member_id: member.user.id } },
      })
      // Gone already is what was asked for.
      if (!response.ok && response.status !== 404) throw refusal(response, error)
    },
    onSuccess: () => onDone(t('members.removed', { name })),
  })

  return (
    <div className="flex flex-col gap-4">
      {remove.error !== null && <Notice tone="error">{memberFailure(remove.error)}</Notice>}
      <Confirm
        tone="danger"
        question={t('members.removeQuestion', { name, organization: organization.name })}
        action={t(remove.isPending ? 'members.removing' : 'members.remove')}
        cancel={t('action.cancel')}
        busy={remove.isPending}
        onConfirm={() => {
          remove.mutate()
        }}
        onCancel={onCancel}
      >
        <p>{t('members.removeWarning')}</p>
      </Confirm>
    </div>
  )
}

function MemberList({ api, members }: { api: Api; members: Member[] }) {
  const { user, role, organization } = useMe()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState<{ action: 'role' | 'remove'; member: Member }>()
  const [done, setDone] = useState<string>()
  const title = useRef<HTMLHeadingElement>(null)

  const act = (action: 'role' | 'remove', member: Member) => {
    setDone(undefined)
    setOpen({ action, member })
  }
  const canChange = (member: Member) =>
    member.user.id !== user.id && rolesFor(role).includes(member.role)

  const columns: Column<Member>[] = [
    {
      header: t('members.name'),
      cell: (member) => (
        <span className="max-md:wrap-anywhere md:block md:max-w-60 md:wrap-break-word">
          {member.user.display_name}
          {member.user.id === user.id && ` ${t('members.you')}`}
        </span>
      ),
    },
    {
      header: t('field.email'),
      cell: (member) => <span className="min-w-0 wrap-anywhere">{member.user.email}</span>,
    },
    { header: t('members.role'), cell: (member) => t(`role.${member.role}`) },
    {
      header: t('members.joined'),
      numeric: true,
      cell: ({ joined_at: joinedAt }) => formatDate(joinedAt, organization.timezone),
    },
    {
      header: t('members.actions'),
      cell: (member) =>
        canChange(member) && (
          <span className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              aria-label={t('members.changeRoleOf', { name: member.user.display_name })}
              onClick={() => {
                act('role', member)
              }}
            >
              {t('members.changeRole')}
            </Button>
            <Button
              variant="secondary"
              aria-label={`${t('members.remove')} ${member.user.display_name}`}
              onClick={() => {
                act('remove', member)
              }}
            >
              {t('members.remove')}
            </Button>
          </span>
        ),
    },
  ]

  const Action = open?.action === 'role' ? RoleForm : RemoveMember
  return (
    <Card>
      <h2 ref={title} tabIndex={-1} className="text-title">
        {t('members.title')}
      </h2>
      <Table
        caption={t('members.caption')}
        columns={columns}
        rows={members}
        rowKey={(member) => member.user.id}
      />
      {done !== undefined && <Notice>{done}</Notice>}
      {open !== undefined && (
        <Action
          key={`${open.action} ${open.member.user.id}`}
          api={api}
          member={open.member}
          onDone={async (message) => {
            await queryClient.invalidateQueries({ queryKey: membersQuery(api).queryKey })
            // The button of someone who was removed is gone. Any other button gets
            // the focus back after this.
            title.current?.focus()
            setDone(message)
            setOpen(undefined)
          }}
          onCancel={() => {
            setOpen(undefined)
          }}
        />
      )}
    </Card>
  )
}

export function Members({ api }: { api: Api }) {
  const canSee = useMe().role !== 'viewer'
  const members = useQuery({ ...membersQuery(api), enabled: canSee })
  const invites = useQuery({ ...invitesQuery(api), enabled: canSee })

  return (
    <SettingsPage title={t('members.pageTitle')} errors={[members.error, invites.error]}>
      {members.data === undefined ? (
        <Card as="div">
          <QueryFallback query={members} loading={t('members.loading')} />
        </Card>
      ) : (
        <MemberList api={api} members={members.data} />
      )}
      {/* Not before how high the list above it is, or it would jump down. Asked for all the same. */}
      {(members.data !== undefined || members.errorUpdateCount > 0) && (
        <Invites api={api} query={invites} />
      )}
    </SettingsPage>
  )
}
