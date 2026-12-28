import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { components } from '../../lib/api/schema.gen'
import { t } from '../../lib/i18n'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

type Schemas = components['schemas']

let fake: FakeApi

const membersUrl = apiUrl('/api/v1/org/members')
const invitesUrl = apiUrl('/api/v1/org/invites')
const keysUrl = apiUrl('/api/v1/org/api-keys')

const person = (id: string, name: string, role: Schemas['Role']): Schemas['Member'] => ({
  user: { id, email: `${id}@renovasirapi.id`, display_name: name },
  role,
  joined_at: '2026-12-09T03:00:00Z',
})

let members: Schemas['Member'][]
let invites: Schemas['Invite'][]

beforeEach(() => {
  localStorage.clear()
  fake = new FakeApi()
  members = [
    { user: owner.user, role: 'owner', joined_at: '2026-12-01T18:30:00Z' },
    person('dewi', 'Dewi Lestari', 'viewer'),
    person('tono', 'Tono Hartono', 'owner'),
  ]
  invites = [
    {
      id: 'i1',
      email: 'made@renovasirapi.id',
      role: 'admin',
      expires_at: '2099-01-01T03:00:00Z',
      invited_by: { id: 'tono', name: 'Tono Hartono' },
    },
    {
      id: 'i2',
      email: 'lama@renovasirapi.id',
      role: 'owner',
      expires_at: '2020-01-01T03:00:00Z',
      invited_by: { id: owner.user.id, name: owner.user.display_name },
    },
  ]
  server.use(
    ...fake.handlers,
    http.get(membersUrl, () => HttpResponse.json({ items: members })),
    http.get(invitesUrl, () => HttpResponse.json({ items: invites })),
    http.get(apiUrl('/api/v1/sources'), () =>
      HttpResponse.json({ items: [{ id: 's1', name: "Jum'at Berkah", kind: 'other' }] }),
    ),
  )
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
const rowOf = (name: RegExp) => screen.findByRole('row', { name })
const removeDewi = () => `${t('members.remove')} Dewi Lestari`
const roleOfDewi = () => t('members.changeRoleOf', { name: 'Dewi Lestari' })

describe('settings for a viewer', () => {
  it.each(['', '/anggota', '/api', '/aktivitas'])('explain the refusal at %s', async (path) => {
    // Without a handler for the rest: nothing else may be asked for.
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp(`/pengaturan${path}`)
    expect(await screen.findByText(t('settings.forbidden'))).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: t('settings.sections') })).toBeNull()
  })

  it('disappear when the role no longer allows them', async () => {
    fake.signedInBefore()
    const { queryClient } = renderApp('/pengaturan/anggota')
    await rowOf(/Dewi Lestari/)
    server.use(http.get(membersUrl, () => problem(403)))
    await act(() => queryClient.invalidateQueries({ queryKey: ['members'] }))

    expect(await screen.findByText(t('settings.forbidden'))).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('members', () => {
  it('are listed with dates in the timezone of the organization', async () => {
    fake.signedInBefore()
    renderApp('/pengaturan/anggota')
    // 18.30 UTC is already the next day in Jakarta.
    expect(await rowOf(/Sari Wulandari \(Anda\)/)).toHaveTextContent('2 Des 2026')
    expect(within(await rowOf(/^Sari Wulandari/)).queryByRole('button')).toBeNull()
    expect(within(await rowOf(/^Tono Hartono/)).getAllByRole('button')).toHaveLength(2)
  })

  it('that are owners cannot be changed by an admin', async () => {
    fake.signedInBefore({ ...owner, role: 'admin', user: { ...owner.user, id: 'admin' } })
    renderApp('/pengaturan/anggota')
    expect(within(await rowOf(/^Tono Hartono/)).queryByRole('button')).toBeNull()
    press(roleOfDewi())
    const options = within(screen.getByLabelText(t('members.newRole'))).getAllByRole('option')
    expect(options.map(({ textContent }) => textContent)).toEqual([
      t('role.viewer'),
      t('role.admin'),
    ])
  })

  it('get another role, and the focus goes there and back', async () => {
    fake.signedInBefore()
    server.use(
      http.patch(`${membersUrl}/:id`, async ({ request, params }) => {
        const { role } = (await request.json()) as Schemas['MemberUpdate']
        members = members.map((one) => (one.user.id === params.id ? { ...one, role } : one))
        return HttpResponse.json(members.find((one) => one.user.id === params.id))
      }),
    )
    renderApp('/pengaturan/anggota')
    await rowOf(/Dewi Lestari/)
    const opener = screen.getByRole('button', { name: roleOfDewi() })
    opener.focus()
    fireEvent.click(opener)
    const select = screen.getByLabelText(t('members.newRole'))
    expect(select).toHaveFocus()
    fireEvent.change(select, { target: { value: 'admin' } })
    press(t('action.save'))

    const saved = t('members.roleSaved', { name: 'Dewi Lestari', role: t('role.admin') })
    expect(await screen.findByText(saved)).toBeInTheDocument()
    expect(await rowOf(/Dewi Lestari/)).toHaveTextContent(t('role.admin'))
    expect(opener).toHaveFocus()
  })

  it('are removed after a question, or stay with the reason', async () => {
    fake.signedInBefore()
    let status = 409
    server.use(
      http.delete(`${membersUrl}/:id`, ({ params }) => {
        if (status !== 204) return problem(status)
        members = members.filter(({ user }) => user.id !== params.id)
        return new HttpResponse(null, { status })
      }),
    )
    renderApp('/pengaturan/anggota')
    await rowOf(/Dewi Lestari/)
    press(removeDewi())
    const question = t('members.removeQuestion', {
      name: 'Dewi Lestari',
      organization: owner.organization.name,
    })
    const box = screen.getByRole('group', { name: question })
    fireEvent.click(within(box).getByRole('button', { name: t('members.remove') }))
    expect(await screen.findByText(t('members.lastOwner'))).toBeInTheDocument()

    status = 204
    fireEvent.click(within(box).getByRole('button', { name: t('members.remove') }))
    expect(
      await screen.findByText(t('members.removed', { name: 'Dewi Lestari' })),
    ).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Dewi Lestari/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t('members.title') })).toHaveFocus()
  })

  it('that someone else removed meanwhile count as removed, but get no role', async () => {
    fake.signedInBefore()
    server.use(
      http.patch(`${membersUrl}/:id`, () => problem(404)),
      http.delete(`${membersUrl}/:id`, () => problem(404)),
    )
    renderApp('/pengaturan/anggota')
    await rowOf(/Dewi Lestari/)
    press(roleOfDewi())
    fireEvent.change(screen.getByLabelText(t('members.newRole')), { target: { value: 'admin' } })
    press(t('action.save'))
    expect(await screen.findByText(t('members.gone'))).toBeInTheDocument()

    members = members.filter(({ user }) => user.id !== 'dewi')
    press(removeDewi())
    press(t('members.remove'))
    expect(
      await screen.findByText(t('members.removed', { name: 'Dewi Lestari' })),
    ).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Dewi Lestari/ })).not.toBeInTheDocument()
  })

  it('can be loaded again after a failure', async () => {
    fake.signedInBefore()
    server.use(http.get(membersUrl, () => problem(404), { once: true }))
    renderApp('/pengaturan/anggota')
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.server'))
    press(t('action.retry'))
    expect(await rowOf(/Dewi Lestari/)).toBeInTheDocument()
  })
})

describe('invites', () => {
  const invite = (email: string, role: string) => {
    fireEvent.change(screen.getByLabelText(t('field.email')), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(t('members.role')), { target: { value: role } })
    press(t('invites.submit'))
  }

  it('say when they expire, and can be revoked', async () => {
    fake.signedInBefore()
    server.use(
      http.delete(`${invitesUrl}/:id`, ({ params }) => {
        invites = invites.filter(({ id }) => id !== params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    renderApp('/pengaturan/anggota')
    expect(await rowOf(/lama@renovasirapi.id/)).toHaveTextContent('sudah lewat')
    expect(await rowOf(/lama@renovasirapi.id/)).toHaveTextContent('Sari Wulandari')
    expect(await rowOf(/made@renovasirapi.id/)).toHaveTextContent('Tono Hartono')
    expect(await rowOf(/made@renovasirapi.id/)).not.toHaveTextContent('sudah lewat')

    press(`${t('invites.revoke')} made@renovasirapi.id`)
    const email = 'made@renovasirapi.id'
    const box = screen.getByRole('group', { name: t('invites.revokeQuestion', { email }) })
    fireEvent.click(within(box).getByRole('button', { name: t('invites.revoke') }))
    expect(await screen.findByText(t('invites.revoked', { email }))).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /made@/ })).not.toBeInTheDocument()
  })

  it('are sent, and the form is empty again', async () => {
    fake.signedInBefore()
    server.use(
      http.post(invitesUrl, async ({ request }) => {
        const body = (await request.json()) as Schemas['InviteCreate']
        const sent = {
          ...body,
          id: 'i3',
          expires_at: '2099-01-08T03:00:00Z',
          invited_by: { id: owner.user.id, name: owner.user.display_name },
        }
        invites = [sent, ...invites]
        return HttpResponse.json(sent, { status: 201 })
      }),
    )
    renderApp('/pengaturan/anggota')
    await rowOf(/made@/)
    invite('bukan-email', '')
    expect(await screen.findByText(t('field.invalidEmail'))).toBeInTheDocument()
    expect(screen.getByText(t('field.pickOne'))).toBeInTheDocument()

    invite('baru@renovasirapi.id', 'viewer')
    const sent = t('invites.sent', { email: 'baru@renovasirapi.id' })
    expect(await screen.findByText(sent)).toBeInTheDocument()
    expect(await rowOf(/baru@renovasirapi.id/)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByLabelText(t('field.email'))).toHaveValue('')
    })
  })

  it('are loaded again when sending one fails', async () => {
    fake.signedInBefore()
    server.use(
      http.post(invitesUrl, () => {
        // Someone else revoked it meanwhile.
        invites = invites.filter(({ email }) => email !== 'made@renovasirapi.id')
        return problem(503)
      }),
    )
    renderApp('/pengaturan/anggota')
    await rowOf(/made@/)
    invite('made@renovasirapi.id', 'admin')
    expect(await screen.findByText(t('invites.notSent'))).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /made@/ })).not.toBeInTheDocument()
    })
  })

  it('that fail say why', async () => {
    fake.signedInBefore()
    let answer = () =>
      problem(422, [{ field: 'email', code: 'already_member', message: 'is a member' }])
    server.use(http.post(invitesUrl, () => answer()))
    renderApp('/pengaturan/anggota')
    await rowOf(/made@/)
    invite('dewi@renovasirapi.id', 'viewer')
    expect(await screen.findByText(t('field.alreadyMember'))).toBeInTheDocument()

    answer = () => problem(503)
    press(t('invites.submit'))
    expect(await screen.findByText(t('invites.notSent'))).toBeInTheDocument()
    answer = () => problem(409)
    press(t('invites.submit'))
    expect(await screen.findByText(t('invites.noMail'))).toBeInTheDocument()
    answer = () => problem(429, undefined, { 'Retry-After': '6' })
    press(t('invites.submit'))
    expect(await screen.findByText(t('failure.tooMany', { seconds: 6 }))).toBeInTheDocument()
  })
})

describe('organization settings', () => {
  it('says how hours shift before another timezone is saved', async () => {
    fake.signedInBefore()
    renderApp('/pengaturan')
    await heading(t('settings.organizationTitle'))
    const pick = (value: string) => {
      fireEvent.change(screen.getByLabelText(t('settings.timezone')), { target: { value } })
    }
    expect(screen.queryByText(/ikut bergeser/)).not.toBeInTheDocument()
    pick('Asia/Makassar')
    expect(
      await screen.findByText(/bergeser: 09\.00 WIB menjadi 10\.00 WITA\./),
    ).toBeInTheDocument()
    // Another name for the same clock.
    pick('Asia/Pontianak')
    expect(screen.queryByText(/ikut bergeser/)).not.toBeInTheDocument()
    pick('Asia/Jayapura')
    expect(await screen.findByText(/menjadi 11\.00 WIT\./)).toBeInTheDocument()
    pick('Asia/Jakarta')
    expect(screen.queryByText(/ikut bergeser/)).not.toBeInTheDocument()
  })

  it.each([
    [
      'Asia/Jakarta',
      'Pacific/Honolulu',
      '09.00 WIB menjadi 16.00 Pacific/Honolulu, sehari sebelumnya.',
    ],
    [
      'Pacific/Honolulu',
      'Asia/Jakarta',
      '09.00 Pacific/Honolulu menjadi 02.00 WIB, sehari sesudahnya.',
    ],
  ])('says when hours shift to another day: %s to %s', async (timezone, value, shift) => {
    fake.signedInBefore({ ...owner, organization: { ...owner.organization, timezone } })
    renderApp('/pengaturan')
    await heading(t('settings.organizationTitle'))
    fireEvent.change(screen.getByLabelText(t('settings.timezone')), { target: { value } })
    expect(await screen.findByText(new RegExp(shift.replaceAll('.', '\\.')))).toBeInTheDocument()
  })

  it('sends only what was changed', async () => {
    fake.signedInBefore()
    const bodies: unknown[] = []
    server.use(
      http.patch(apiUrl('/api/v1/org'), async ({ request }) => {
        const body = (await request.json()) as Schemas['OrganizationUpdate']
        bodies.push(body)
        return HttpResponse.json({ ...owner.organization, ...body })
      }),
    )
    renderApp('/pengaturan')
    await heading(t('settings.organizationTitle'))
    const timezone = screen.getByLabelText(t('settings.timezone'))
    expect(timezone).toHaveValue('Asia/Jakarta')
    expect(within(timezone).getByRole('option', { name: 'Asia/Kolkata' })).toBeInTheDocument()
    expect(within(timezone).queryByRole('option', { name: 'Asia/Calcutta' })).toBeNull()
    fireEvent.change(screen.getByLabelText(t('settings.timezone')), {
      target: { value: 'Asia/Makassar' },
    })
    press(t('action.save'))
    expect(await screen.findByText(t('settings.saved'))).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText(t('settings.phones')))
    press(t('action.save'))
    await waitFor(() => {
      expect(bodies).toEqual([{ timezone: 'Asia/Makassar' }, { store_contact_phones: true }])
    })
  })
})

describe('api keys', () => {
  const key: Schemas['ApiKey'] = {
    id: 'k1',
    name: 'Formulir situs',
    prefix: 'corong_k7f2mq9x',
    require_signature: false,
    created_at: '2026-12-02T03:00:00Z',
    last_used_at: null,
    revoked_at: null,
  }

  it('are shown once, with a command that uses them', async () => {
    fake.signedInBefore()
    let keys: Schemas['ApiKey'][] = []
    server.use(
      http.get(keysUrl, () => HttpResponse.json({ items: keys })),
      http.post(keysUrl, async ({ request }) => {
        const body = (await request.json()) as Schemas['ApiKeyCreate']
        const created = {
          ...key,
          name: body.name,
          require_signature: body.require_signature,
        }
        keys = [created]
        return HttpResponse.json(
          { api_key: created, key: 'corong_k7f2mq9x_utuh', signing_secret: 'rahasia-hmac' },
          { status: 201 },
        )
      }),
    )
    const writeText = vi.fn(() => Promise.resolve())
    // jsdom has no clipboard.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    renderApp('/pengaturan/api')
    expect(await screen.findByText(t('apiKeys.empty'))).toBeInTheDocument()
    expect(await screen.findByText(/API_KEY_ANDA'/)).toHaveTextContent(String.raw`Jum'\''at Berkah`)

    fireEvent.change(screen.getByLabelText(t('apiKeys.name')), { target: { value: 'Aplikasi' } })
    fireEvent.click(screen.getByLabelText(t('apiKeys.requireSignature')))
    press(t('apiKeys.new'))
    const title = await screen.findByRole('heading', {
      name: t('apiKeys.createdTitle', { name: 'Aplikasi' }),
    })
    await waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(screen.getByText('corong_k7f2mq9x_utuh')).toBeInTheDocument()
    expect(screen.getByText('rahasia-hmac')).toBeInTheDocument()
    expect(screen.getByText(/^body=/)).toHaveTextContent('Bearer corong_k7f2mq9x_utuh')
    const [copy] = screen.getAllByRole('button', { name: t('action.copy') })
    if (copy) fireEvent.click(copy)
    expect(await screen.findByText(t('action.copied'))).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('corong_k7f2mq9x_utuh')

    press(t('apiKeys.done'))
    expect(screen.queryByText(/corong_k7f2mq9x_utuh/)).not.toBeInTheDocument()
    expect(await rowOf(/Aplikasi/)).toHaveTextContent(t('apiKeys.neverUsed'))
  })

  it('can be revoked, and there is a limit', async () => {
    fake.signedInBefore()
    let keys = [key]
    server.use(
      http.get(keysUrl, () => HttpResponse.json({ items: keys })),
      http.post(keysUrl, () => problem(409)),
      http.delete(`${keysUrl}/:id`, () => {
        keys = [{ ...key, revoked_at: '2026-12-10T03:00:00Z' }]
        return new HttpResponse(null, { status: 204 })
      }),
    )
    renderApp('/pengaturan/api')
    await rowOf(/Formulir situs/)
    fireEvent.change(screen.getByLabelText(t('apiKeys.name')), { target: { value: 'Aplikasi' } })
    press(t('apiKeys.new'))
    expect(await screen.findByText(t('apiKeys.limit'))).toBeInTheDocument()

    press(`${t('invites.revoke')} Formulir situs`)
    const box = screen.getByRole('group', {
      name: t('apiKeys.revokeQuestion', { name: 'Formulir situs' }),
    })
    fireEvent.click(within(box).getByRole('button', { name: t('invites.revoke') }))
    expect(
      await screen.findByText(t('apiKeys.revoked', { name: 'Formulir situs' })),
    ).toBeInTheDocument()
    expect(await rowOf(/Formulir situs/)).toHaveTextContent('dicabut 10 Des 2026')
  })
})

describe('activity', () => {
  const entry = (id: string, action: string, name: string | null, meta: object) => ({
    id,
    actor: { id: 'u1', name: 'Sari Wulandari' },
    action,
    entity: 'x',
    entity_id: id,
    entity_name: name,
    meta,
    created_at: '2026-12-09T18:30:00Z',
  })

  it('shows entries as sentences, page by page', async () => {
    fake.signedInBefore()
    const first = [
      entry('1', 'member.role_changed', 'Dewi Lestari', { from: 'viewer', to: 'admin' }),
      entry('2', 'invite.revoked', null, { role: 'viewer', reason: 'not_sent' }),
      entry('3', 'organization.updated', 'x', {
        timezone: 'Asia/Makassar',
        store_contact_phones: false,
      }),
      entry('6', 'invite.revoked', null, { role: 'owner', reason: 'sender' }),
      entry('7', 'invite.restored', null, { role: 'admin' }),
      entry('8', 'leads.exported', 'x', { rows: 1284, searched: true }),
    ]
    const second = [entry('4', 'something.new', null, {}), entry('5', 'invite.created', null, {})]
    server.use(
      http.get(apiUrl('/api/v1/org/audit-log'), ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'lanjut'
          ? HttpResponse.json({ items: second, next_cursor: null })
          : HttpResponse.json({ items: first, next_cursor: 'lanjut' }),
      ),
    )
    renderApp('/pengaturan/aktivitas')
    expect(
      await screen.findByText('Mengubah peran Dewi Lestari dari Hanya lihat ke Admin'),
    ).toBeInTheDocument()
    expect(screen.getAllByText('10 Des 2026, 01.30')).toHaveLength(6)
    expect(screen.getByText('Mengunduh 1.284 prospek sebagai CSV')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Undangan batal karena pengirimnya tidak berhak lagi mengundang, perannya Pemilik',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Mengembalikan undangan sebelumnya, perannya Admin, karena yang baru gagal dikirim',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Undangan batal karena emailnya gagal dikirim, perannya Hanya lihat'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Mengubah pengaturan: zona waktu jadi WITA (Makassar) dan nomor telepon tidak disimpan',
      ),
    ).toBeInTheDocument()

    press(t('leads.more'))
    expect(await screen.findByText('something.new')).toBeInTheDocument()
    const all = screen.getByText(t('activity.shownAll', { count: 8 }))
    await waitFor(() => {
      expect(all).toHaveFocus()
    })
  })

  it('says what changed about a lead', async () => {
    fake.signedInBefore()
    const updated = (id: string, meta: object, name: string | null = 'Rizal Hutagalung') =>
      entry(id, 'lead.updated', name, meta)
    const items = [
      updated('1', {
        fields: ['contact_name', 'contact_phone', 'value_idr'],
        value_idr: { from: 10_000_000, to: 7_500_000 },
      }),
      updated('2', { fields: ['value_idr'], value_idr: { from: null, to: 0 } }),
      updated('3', { fields: ['source_id', 'partner_id', 'created_at'] }, null),
      updated('4', { fields: ['value_idr'], value_idr: 'x' }, 'Ayu Lubis'),
      updated('5', {}, 'Wahyu Prasetyo'),
      updated('6', { fields: ['notes', 3] }, 'Nyoman Wijaya'),
      entry('7', 'lead.move_undone', 'Rizal Hutagalung', { from: 'won', to: 'contacted' }),
      entry('8', 'lead.move_undone', null, {}),
      entry('9', 'lead.move_undone', 'Ayu Lubis', {
        from: 'won',
        to: 'new',
        occurred_at: '2026-11-28T02:10:00Z',
      }),
      updated(
        '10',
        {
          fields: ['created_at'],
          created_at: { from: '2026-11-28T02:10:00Z', to: '2026-11-27T02:00:00Z' },
        },
        'Ayu Lubis',
      ),
      updated('11', { fields: ['lost_reason'] }),
      entry('12', 'lead.note_deleted', 'Rizal Hutagalung', {}),
      entry('13', 'import.leads_deleted', 'november.csv', { leads: 1203, worked_on: 4 }),
      entry('14', 'import.leads_deleted', null, {}),
      entry('16', 'lead.deleted', null, { stage: 'won', created_at: '2026-09-09T02:10:00Z' }),
      entry('17', 'lead.deleted', null, {}),
      entry('15', 'import.leads_deleted', 'oktober.csv', { leads: 1203, worked_on: 4, won: 12 }),
    ]
    server.use(
      http.get(apiUrl('/api/v1/org/audit-log'), () =>
        HttpResponse.json({ items, next_cursor: null }),
      ),
    )
    renderApp('/pengaturan/aktivitas')
    for (const sentence of [
      'Mengubah data prospek Rizal Hutagalung: nama kontak, nomor telepon, dan nilai dari Rp 10.000.000 jadi Rp 7.500.000',
      'Mengubah data prospek Rizal Hutagalung: nilai dari kosong jadi Rp 0',
      'Mengubah data prospek yang sudah tidak ada: sumber, mitra, dan waktu masuk',
      'Mengubah data prospek Ayu Lubis: nilai',
      'Mengubah data prospek Wahyu Prasetyo',
      'Mengubah data prospek Nyoman Wijaya: notes',
      'Membatalkan perpindahan terakhir prospek Rizal Hutagalung, dari Menang kembali ke Dihubungi',
      'Membatalkan perpindahan terakhir prospek yang sudah tidak ada, dari ? kembali ke ?',
      'Membatalkan perpindahan terakhir prospek Ayu Lubis, dari Menang (terjadi 28 Nov 2026, 09.10) kembali ke Baru',
      'Mengubah data prospek Ayu Lubis: waktu masuk dari 28 Nov 2026, 09.10 jadi 27 Nov 2026, 09.00',
      'Mengubah data prospek Rizal Hutagalung: alasan tidak jadi',
      'Menghapus catatan di prospek Rizal Hutagalung',
      'Menghapus prospek di tahap Menang, masuk 9 Sep 2026, 09.10',
      'Menghapus prospek',
      'Menghapus 1.203 prospek dari impor november.csv',
      'Menghapus 1.203 prospek dari impor oktober.csv, 12 di antaranya sudah menang',
    ]) {
      expect(await screen.findByText(sentence)).toBeInTheDocument()
    }
  })

  it('says so when there is nothing yet', async () => {
    fake.signedInBefore()
    server.use(
      http.get(apiUrl('/api/v1/org/audit-log'), () =>
        HttpResponse.json({ items: [], next_cursor: null }),
      ),
    )
    renderApp('/pengaturan/aktivitas')
    expect(await screen.findByText(t('activity.empty'))).toBeInTheDocument()
    expect(screen.getByText(t('activity.intro'))).toBeInTheDocument()
  })
})
