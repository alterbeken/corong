import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'

import { sessionHeader } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { darma, instagram, whatsapp } from '../../test/leads'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'

let fake: FakeApi
const sourcesUrl = apiUrl('/api/v1/sources')
const partnersUrl = apiUrl('/api/v1/partners')

beforeEach(() => {
  localStorage.clear()
  fake = new FakeApi()
  let sources = [whatsapp]
  server.use(
    ...fake.handlers,
    http.get(sourcesUrl, () => HttpResponse.json({ items: sources })),
    http.get(partnersUrl, () => HttpResponse.json({ items: [darma] })),
    http.post(sourcesUrl, async ({ request }) => {
      if (request.headers.get(sessionHeader) === null) return problem(400)
      expect(await request.json()).toEqual({ name: instagram.name, kind: 'ads' })
      sources = [instagram, whatsapp]
      return HttpResponse.json(instagram, { status: 201 })
    }),
  )
})

// The section under a heading.
const section = async (name: string) => {
  const title = await screen.findByRole('heading', { level: 2, name })
  const found = title.closest('section')
  if (found === null) throw new Error(`${name} is not in a section`)
  return within(found)
}

describe('sources and partners', () => {
  it('adds a source', async () => {
    fake.signedInBefore()
    renderApp('/pengaturan/sumber')
    const sources = await section(t('sources.title'))
    fireEvent.change(sources.getByLabelText(t('reference.name')), {
      target: { value: instagram.name },
    })
    fireEvent.change(sources.getByLabelText(t('sources.kind')), { target: { value: 'ads' } })
    fireEvent.click(sources.getByRole('button', { name: t('sources.add') }))

    expect(await sources.findByText('Iklan Instagram tersimpan.')).toBeInTheDocument()
    expect(sources.getByRole('rowheader', { name: instagram.name })).toBeInTheDocument()
    expect(sources.getByLabelText(t('reference.name'))).toHaveValue('')
  })

  it('says that a name is taken', async () => {
    fake.signedInBefore()
    server.use(
      http.post(partnersUrl, () => problem(422, [{ field: 'name', code: 'taken', message: '' }])),
    )
    renderApp('/pengaturan/sumber')
    const partners = await section(t('partners.title'))
    fireEvent.change(partners.getByLabelText(t('reference.name')), {
      target: { value: darma.name },
    })
    fireEvent.click(partners.getByRole('button', { name: t('partners.add') }))
    expect(await partners.findByText(t('field.taken'))).toBeInTheDocument()
  })

  it('switches a partner off', async () => {
    fake.signedInBefore()
    let body: unknown
    server.use(
      http.patch(`${partnersUrl}/${darma.id}`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ...darma, active: false })
      }),
    )
    renderApp('/pengaturan/sumber')
    const partners = await section(t('partners.title'))
    const edit = partners.getByRole('button', { name: `${t('action.edit')} ${darma.name}` })
    expect(screen.queryByText(t('reference.renameHint'))).not.toBeInTheDocument()
    fireEvent.click(edit)
    // A form elsewhere sends the old name, and its leads would be refused.
    expect(screen.getByText(t('reference.renameHint'))).toBeInTheDocument()
    expect(partners.getByLabelText(t('reference.name'))).toHaveValue(darma.name)
    expect(partners.getByLabelText(t('reference.name'))).toHaveFocus()
    fireEvent.change(partners.getByLabelText(t('partners.status')), {
      target: { value: 'inactive' },
    })
    fireEvent.click(partners.getByRole('button', { name: t('action.save') }))

    await waitFor(() => {
      expect(body).toEqual({ name: darma.name, active: false })
    })
    expect(await partners.findByRole('button', { name: t('partners.add') })).toBeInTheDocument()
    expect(edit).toHaveFocus()
  })

  it('is read only for viewers', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp('/pengaturan/sumber')
    const sources = await section(t('sources.title'))
    expect(sources.getByRole('rowheader', { name: whatsapp.name })).toBeInTheDocument()
    expect(sources.queryByRole('button')).not.toBeInTheDocument()
    expect(sources.queryByLabelText(t('reference.name'))).not.toBeInTheDocument()
    // The other sections are not theirs.
    expect(screen.queryByRole('navigation', { name: t('settings.sections') })).toBeNull()
  })
})
