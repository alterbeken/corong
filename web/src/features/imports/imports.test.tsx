import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sessionHeader } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { FakeApi, owner, problem } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { apiUrl, server } from '../../test/server'
import { fileProblem, reportCsv } from './problems'
import type { ImportJob } from './queries'

let fake: FakeApi
let sent: { dryRun: string | null; page: string | null }[]

const importsUrl = apiUrl('/api/v1/imports')
const id = '0197a1c0-0000-7000-8000-0000000000d1'
const preview: ImportJob = {
  status: 'preview',
  filename: 'november.csv',
  total_rows: 214,
  ok_rows: 203,
  duplicate_rows: 9,
  error_rows: 2,
  errors: [
    { row: 17, field: 'source', code: 'unknown_source', message: '' },
    { row: 88, field: 'won_at', code: 'out_of_order', message: '' },
  ],
  errors_truncated: false,
}
const noNotices = {
  rows_without_external_id: 0,
  rows_without_clock_time: 0,
  ignored_columns: [],
  unknown_sources: { names: [], total: 0 },
  unknown_partners: { names: [], total: 0 },
}
const done: ImportJob = { ...preview, id, status: 'completed', created_at: '2026-12-01T03:20:00Z' }

// Vitest cannot send a file made by jsdom, so a simpler kind of form stands in
// here. What the file turns into is up to the browser.
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

beforeEach(() => {
  vi.stubGlobal('FormData', URLSearchParams)
  localStorage.clear()
  sent = []
  fake = new FakeApi()
  server.use(
    ...fake.handlers,
    http.post(importsUrl, ({ request }) => {
      const dryRun = new URL(request.url).searchParams.get('dry_run')
      sent.push({
        dryRun,
        page: request.headers.get(sessionHeader),
      })
      return dryRun === 'true'
        ? HttpResponse.json(preview)
        : HttpResponse.json(done, { status: 201 })
    }),
  )
})

async function choose() {
  const input = await screen.findByLabelText(t('import.file'))
  fireEvent.change(input, { target: { files: [new File(['a,b'], 'november.csv')] } })
}
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}

const phoneSetting = `${t('lead.openPhoneSetting')} ${t('import.newTab')}`

function hold() {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  return { held, release }
}

describe('import', () => {
  it.each([
    ['a result', () => HttpResponse.json(preview)],
    ['a failure', () => problem(500)],
  ])('ignores %s about a file that is no longer chosen', async (_, late) => {
    fake.signedInBefore()
    const { held, release } = hold()
    let asked = 0
    server.use(
      http.post(importsUrl, async () => {
        asked += 1
        if (asked > 1) return HttpResponse.json({ ...preview, ok_rows: 7 })
        await held
        return late()
      }),
    )
    const { queryClient } = renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    await waitFor(() => {
      expect(asked).toBe(1)
    })
    await choose()
    click(t('import.check'))
    await screen.findByRole('button', { name: 'Impor 7 prospek' })

    release()
    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0)
    })
    expect(screen.getByRole('button', { name: 'Impor 7 prospek' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Impor 203 prospek' })).not.toBeInTheDocument()
  })

  it('puts the focus on the file when the import is refused after a while', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })
    const { held, release } = hold()
    server.use(
      http.post(importsUrl, async () => {
        await held
        return HttpResponse.json(
          { title: 'Conflict', status: 409, imported_file: { import_id: id, leads_left: 2 } },
          { status: 409 },
        )
      }),
    )
    run.focus()
    fireEvent.click(run)
    const input = screen.getByLabelText(t('import.file'))
    await waitFor(() => {
      expect(input).toBeDisabled()
    })
    release()
    await screen.findByRole('alert')
    await waitFor(() => {
      expect(input).toHaveFocus()
    })
  })

  it('forgets what it said about a file that was changed without a change event', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    const input = await screen.findByLabelText(t('import.file'))
    const pick = (bytes: number) => {
      const files = [new File([new Uint8Array(bytes)], 'besar.csv')]
      Object.defineProperty(input, 'files', { configurable: true, value: files })
      click(t('import.check'))
    }
    const tooLarge = 4 * 1024 * 1024 + 1
    pick(tooLarge)
    expect(await screen.findByText(t('file.too_large'))).toBeInTheDocument()
    pick(1)
    expect(await screen.findByText(t('import.previewNote'))).toBeInTheDocument()
    expect(screen.queryByText(t('file.too_large'))).not.toBeInTheDocument()
    pick(tooLarge)
    expect(await screen.findByText(t('file.too_large'))).toBeInTheDocument()
    expect(screen.queryByText(t('import.previewNote'))).not.toBeInTheDocument()
  })

  it('shows what would happen before it saves anything', async () => {
    fake.signedInBefore()
    const { address, session } = renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))

    expect(await screen.findByText(t('import.previewNote'))).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: t('import.columns') })).not.toBeInTheDocument()
    expect(screen.getByText(t('problem.unknown_source'))).toBeInTheDocument()
    const page = session.id()
    expect(sent).toEqual([{ dryRun: 'true', page }])

    click('Impor 203 prospek')
    await screen.findByRole('heading', { level: 1, name: t('import.done') })
    expect(address()).toBe(`/prospek/impor/${id}`)
    expect(screen.getByText('november.csv, 1 Des 2026, 10.20')).toBeInTheDocument()
    expect(sent[1]).toEqual({ dryRun: 'false', page })
  })

  it('points out what may not be what was meant, before it is imported', async () => {
    fake.signedInBefore()
    server.use(
      http.post(
        importsUrl,
        () =>
          HttpResponse.json({
            ...preview,
            errors: [{ row: 88, field: 'won_at', code: 'out_of_order_midnight', message: '' }],
            notices: {
              rows_without_external_id: 1204,
              rows_without_clock_time: 40,
              ignored_columns: ['Catatan, lama', 'Kota'],
              unknown_sources: { names: [], total: 0 },
              unknown_partners: { names: [], total: 0 },
            },
          } satisfies ImportJob),
        { once: true },
      ),
    )
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))

    await screen.findByRole('heading', { name: t('import.notices') })
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(
      expect.arrayContaining([
        t('import.withoutCode', { count: '1.204' }),
        t('import.withoutClock', { count: 40 }),
        t('import.ignoredColumns', { columns: '“Catatan, lama” dan “Kota”' }),
      ]),
    )
    expect(screen.getByText(t('problem.out_of_order_midnight'))).toBeInTheDocument()

    click('Impor 203 prospek')
    await screen.findByRole('heading', { level: 1, name: t('import.done') })
    expect(screen.queryByText(t('import.notices'))).not.toBeInTheDocument()
  })

  it.each([
    [false, 1],
    [true, 0],
  ])('says before the file is sent whether its numbers are lost: %s', async (stores, times) => {
    fake.signedInBefore({
      ...owner,
      organization: { ...owner.organization, store_contact_phones: stores },
    })
    renderApp('/prospek/impor')
    await screen.findByLabelText(t('import.file'))
    expect(screen.queryAllByText(t('import.phonesNotStored'), { exact: false })).toHaveLength(times)
    expect(screen.queryAllByRole('link', { name: phoneSetting })).toHaveLength(times)
  })

  it.each([
    ['another tab', () => fireEvent(document, new Event('visibilitychange', { bubbles: true }))],
    ['another window', () => fireEvent.focus(window)],
  ])('notices numbers are kept after a visit to %s, with the file', async (_, comeBack) => {
    const me = { ...owner }
    fake.signedInBefore(me)
    renderApp('/prospek/impor')
    await choose()
    const input = screen.getByLabelText<HTMLInputElement>(t('import.file'))
    const link = screen.getByRole('link', { name: phoneSetting })
    expect(link).toHaveAttribute('href', '/pengaturan')
    expect(link).toHaveAttribute('target', '_blank')
    click(t('import.check'))
    await screen.findByText(t('import.previewNote'))

    link.focus()
    me.organization = { ...owner.organization, store_contact_phones: true }
    comeBack()
    await waitFor(() => {
      expect(link).not.toBeInTheDocument()
    })
    expect(screen.queryByText(t('import.phonesNotStored'), { exact: false })).toBeNull()
    expect(input).toHaveFocus()
    expect(input.files?.[0]?.name).toBe('november.csv')
    expect(screen.getByRole('button', { name: 'Impor 203 prospek' })).toBeEnabled()
  })

  it('has no remarks on a file without anything odd', async () => {
    fake.signedInBefore()
    server.use(
      http.post(importsUrl, () =>
        HttpResponse.json({
          ...preview,
          notices: noNotices,
        } satisfies ImportJob),
      ),
    )
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    await screen.findByText(t('import.previewNote'))
    expect(screen.queryByText(t('import.notices'))).not.toBeInTheDocument()
  })

  it('forgets the preview when another file is chosen', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    await screen.findByText(t('import.previewNote'))
    await choose()
    await waitFor(() => {
      expect(screen.queryByText(t('import.previewNote'))).not.toBeInTheDocument()
    })
  })

  it('wants a file', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    fireEvent.click(await screen.findByRole('button', { name: t('import.check') }))
    expect(await screen.findByText(t('file.required'))).toBeInTheDocument()
    expect(screen.getByLabelText(t('import.file'))).toHaveFocus()
    expect(sent).toEqual([])
  })

  it('does not send a file the server would refuse', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    const input = await screen.findByLabelText(t('import.file'))
    const file = (bytes: number) => new File([new Uint8Array(bytes)], 'besar.csv')
    fireEvent.change(input, { target: { files: [file(4 * 1024 * 1024 + 1)] } })
    click(t('import.check'))
    await waitFor(() => {
      expect(input).toHaveAccessibleDescription(t('file.too_large'))
    })
    expect(input).toHaveFocus()
    expect(sent).toEqual([])

    fireEvent.change(input, { target: { files: [file(4 * 1024 * 1024)] } })
    click(t('import.check'))
    expect(await screen.findByText(t('import.previewNote'))).toBeInTheDocument()
  })

  it('names the columns that are missing', async () => {
    fake.signedInBefore()
    server.use(
      http.post(importsUrl, () =>
        problem(422, [
          { field: 'created_at', code: 'missing_column', message: '' },
          { field: 'source', code: 'missing_column', message: '' },
        ]),
      ),
    )
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    await waitFor(() => {
      expect(screen.getByLabelText(t('import.file'))).toHaveAccessibleDescription(
        'Kolom ini tidak ditemukan: created_at, source.',
      )
    })
  })

  it('says why a file cannot be imported again, and links to the leads in the way', async () => {
    const again = () =>
      HttpResponse.json(
        { title: 'Conflict', status: 409, imported_file: { import_id: id, leads_left: 1203 } },
        { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
      )
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })

    // Someone else was faster, and then the same file is checked once more.
    server.use(http.post(importsUrl, again))
    for (const button of [run, screen.getByRole('button', { name: t('import.check') })]) {
      fireEvent.click(button)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(t('import.repeated', { count: '1.203' }))
      expect(within(alert).getByRole('link', { name: t('import.repeatedLeads') })).toHaveAttribute(
        'href',
        `/prospek?import_id=${id}`,
      )
      expect(within(alert).getByRole('link', { name: t('import.repeatedResult') })).toHaveAttribute(
        'href',
        `/prospek/impor/${id}`,
      )
      // The numbers of the check before are not true any more.
      expect(screen.queryByText(t('import.previewNote'))).not.toBeInTheDocument()
    }
  })

  describe('with names that do not exist yet', () => {
    const check = async (answer: Partial<ImportJob>) => {
      fake.signedInBefore()
      server.use(http.post(importsUrl, () => HttpResponse.json({ ...preview, ...answer })))
      const app = renderApp('/prospek/impor')
      await choose()
      click(t('import.check'))
      await screen.findByText(t('import.previewNote'))
      return app
    }
    const link = () => screen.queryByRole('link', { name: /^Buka Sumber dan mitra/ })
    // As a browser tells it: both the window and the document say so.
    const leaveAndComeBack = () => {
      fireEvent.blur(window)
      fireEvent.focus(window)
      fireEvent(document, new Event('visibilitychange'))
    }

    it('names them and leads to where they are added, without losing the file', async () => {
      await check({
        ok_rows: 0,
        notices: { ...noNotices, unknown_sources: { names: ['WhatsApp', 'Iklan, IG'], total: 2 } },
      })
      expect(screen.getByRole('heading', { name: t('import.missingSources') })).toBeInTheDocument()
      expect(screen.getByText('Sumber: “WhatsApp” dan “Iklan, IG”.')).toBeInTheDocument()
      expect(screen.getByText(t('import.missingAdvice'))).toBeInTheDocument()
      expect(link()).toHaveAttribute('href', '/pengaturan/sumber')
      expect(link()).toHaveAttribute('target', '_blank')
      expect(screen.getByText(t('import.nothingYet'))).toBeInTheDocument()
      expect(screen.queryByText(t('import.missingFirst'))).not.toBeInTheDocument()

      server.use(http.post(importsUrl, () => HttpResponse.json(preview)))
      click(t('import.check'))
      expect(await screen.findByRole('button', { name: 'Impor 203 prospek' })).toBeInTheDocument()
      expect(link()).not.toBeInTheDocument()
    })

    it('warns before only a part of the file is imported', async () => {
      await check({
        notices: {
          ...noNotices,
          unknown_sources: { names: ['WhatsApp'], total: 31 },
          unknown_partners: { names: ['Pak Darma'], total: 1 },
        },
      })
      expect(screen.getByRole('heading', { name: t('import.missingBoth') })).toBeInTheDocument()
      expect(screen.getByText('Sumber: “WhatsApp” dan 30 nama lain.')).toBeInTheDocument()
      expect(screen.getByText('Mitra: “Pak Darma”.')).toBeInTheDocument()
      expect(screen.getByText(t('import.missingFirst'))).toBeInTheDocument()
    })

    it('names partners alone, with the last name that is not in the list', async () => {
      await check({
        ok_rows: 0,
        error_rows: 3,
        notices: {
          ...noNotices,
          unknown_partners: { names: ['<b>Jo</b>', 'Toko “Dua”'], total: 3 },
        },
      })
      expect(screen.getByRole('heading', { name: t('import.missingPartners') })).toBeInTheDocument()
      expect(
        screen.getByText('Mitra: “<b>Jo</b>”, “Toko “Dua””, dan 1 nama lain.'),
      ).toBeInTheDocument()
      expect(screen.queryByText(/^Sumber:/)).not.toBeInTheDocument()
      expect(screen.getByText(t('import.nothingYet'))).toBeInTheDocument()
    })

    it('says nothing about them when there are none', async () => {
      await check({ notices: noNotices })
      expect(link()).not.toBeInTheDocument()
    })

    it('checks the file again when somebody comes back, and moves on from the link', async () => {
      await check({
        ok_rows: 1,
        notices: { ...noNotices, unknown_sources: { names: ['WhatsApp'], total: 1 } },
      })
      link()?.focus()
      const { held, release } = hold()
      let answers = 0
      server.use(
        http.post(importsUrl, async () => {
          answers += 1
          await held
          return HttpResponse.json({ ...preview, ok_rows: 3, notices: noNotices })
        }),
      )
      leaveAndComeBack()
      // The result stays meanwhile, and its button waits.
      const run = screen.getByRole('button', { name: 'Impor 1 prospek' })
      await waitFor(() => {
        expect(run).toHaveAttribute('aria-disabled', 'true')
      })
      release()
      expect(await screen.findByRole('button', { name: 'Impor 3 prospek' })).toBeEnabled()
      expect(screen.getByRole('heading', { name: t('import.preview') })).toHaveFocus()
      expect(answers).toBe(1)
    })

    const missing = { ...noNotices, unknown_sources: { names: ['WhatsApp'], total: 1 } }
    const show = (state: DocumentVisibilityState) => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
      fireEvent(document, new Event('visibilitychange'))
    }

    it.each([
      [
        'another tab',
        () => {
          show('hidden')
          show('visible')
        },
      ],
      [
        'another window',
        () => {
          fireEvent.blur(window)
          fireEvent.focus(window)
        },
      ],
    ])('checks the file again after %s', async (_, visit) => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      await check({ notices: missing })
      server.use(http.post(importsUrl, () => HttpResponse.json({ ...preview, ok_rows: 7 })))
      visit()
      expect(await screen.findByRole('button', { name: 'Impor 7 prospek' })).toBeInTheDocument()
    })

    it('notices that somebody left before the first answer', async () => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      await check({ notices: missing })
      server.use(http.post(importsUrl, () => HttpResponse.json({ ...preview, ok_rows: 7 })))
      fireEvent.focus(window)
      expect(await screen.findByRole('button', { name: 'Impor 7 prospek' })).toBeInTheDocument()
    })

    it('keeps saying why an import failed when somebody comes back', async () => {
      const { queryClient } = await check({ notices: missing })
      server.use(http.post(importsUrl, () => problem(500)))
      click('Impor 203 prospek')
      await screen.findByRole('alert')
      const started = queryClient.getMutationCache().getAll().length
      leaveAndComeBack()
      expect(queryClient.getMutationCache().getAll()).toHaveLength(started)
      expect(screen.getByRole('alert')).toHaveTextContent(t('failure.server'))
    })

    it('checks once more for somebody who comes back during a check', async () => {
      const notices = { ...noNotices, unknown_sources: { names: ['WhatsApp', 'Brosur'], total: 2 } }
      await check({ notices })
      const { held, release } = hold()
      let answers = 0
      server.use(
        http.post(importsUrl, async () => {
          answers += 1
          if (answers === 1) await held
          return HttpResponse.json({ ...preview, notices: answers === 1 ? notices : noNotices })
        }),
      )
      leaveAndComeBack()
      await waitFor(() => {
        expect(answers).toBe(1)
      })
      leaveAndComeBack()
      release()
      await waitFor(() => {
        expect(link()).not.toBeInTheDocument()
      })
      expect(answers).toBe(2)
    })

    it('puts the focus on the file when the check after coming back fails', async () => {
      await check({
        notices: { ...noNotices, unknown_sources: { names: ['WhatsApp'], total: 1 } },
      })
      link()?.focus()
      server.use(http.post(importsUrl, () => problem(503, undefined, { 'Retry-After': '10' })))
      leaveAndComeBack()
      expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.busy'))
      expect(screen.getByLabelText(t('import.file'))).toHaveFocus()
    })

    it.each([
      ['still names them right after an import without them', preview.error_rows, 1],
      ['does not name them if rows came in that the check left out', preview.error_rows - 1, 0],
    ])('%s', async (_, error_rows, times) => {
      await check({
        notices: { ...noNotices, unknown_sources: { names: ['WhatsApp'], total: 1 } },
      })
      server.use(
        http.post(importsUrl, () => HttpResponse.json({ ...done, error_rows }, { status: 201 })),
      )
      click('Impor 203 prospek')
      await screen.findByRole('heading', { level: 1, name: t('import.done') })
      expect(screen.queryAllByText('Sumber: “WhatsApp”.')).toHaveLength(times)
      expect(screen.getByText(t('problem.unknown_source_then'))).toBeInTheDocument()
      expect(screen.queryByText(t('import.missingAdvice'))).not.toBeInTheDocument()
    })

    it('says that a name can be too long to add', async () => {
      const names = [`${'x'.repeat(80)}…`]
      await check({ notices: { ...noNotices, unknown_partners: { names, total: 1 } } })
      expect(screen.getByText(t('import.missingTooLong'))).toBeInTheDocument()
    })

    it('names them after an import whose reported rows do not go that far', async () => {
      await check({ notices: missing })
      const errors = [{ row: 2, field: 'won_at', code: 'out_of_order', message: '' }]
      server.use(
        http.post(importsUrl, () =>
          HttpResponse.json({ ...done, errors, errors_truncated: true }, { status: 201 }),
        ),
      )
      click('Impor 203 prospek')
      expect(await screen.findByText(t('import.missingAfter'))).toBeInTheDocument()
      expect(screen.getByText('Sumber: “WhatsApp”.')).toBeInTheDocument()
    })

    it.each([
      ['unknown_partner', 1],
      ['out_of_order', 0],
    ])('says what to do with rows left out because of %s', async (code, times) => {
      fake.signedInBefore()
      server.use(
        http.get(`${importsUrl}/${id}`, () =>
          HttpResponse.json({ ...done, errors: [{ row: 2, field: 'partner', code, message: '' }] }),
        ),
      )
      renderApp(`/prospek/impor/${id}`)
      await screen.findByRole('heading', { level: 1, name: t('import.done') })
      expect(screen.queryAllByText(t('import.missingAfter'))).toHaveLength(times)
    })
  })

  it('notices that the chosen file was changed on the computer', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    const file = new File(['a,b'], 'november.csv')
    const unreadable = new Blob()
    vi.spyOn(unreadable, 'arrayBuffer').mockRejectedValue(new DOMException('', 'NotReadableError'))
    vi.spyOn(file, 'slice').mockReturnValue(unreadable)
    const input = await screen.findByLabelText(t('import.file'))
    fireEvent.change(input, { target: { files: [file] } })
    click(t('import.check'))
    await waitFor(() => {
      expect(input).toHaveAccessibleDescription(t('file.changed'))
    })
    expect(sent).toEqual([])
  })

  // A file that can be read until it is changed on the computer.
  const changing = () => {
    const file = new File(['a,b'], 'november.csv')
    const read = vi.spyOn(file, 'slice')
    const change = () => {
      const unreadable = new Blob()
      vi.spyOn(unreadable, 'arrayBuffer').mockRejectedValue(
        new DOMException('', 'NotReadableError'),
      )
      read.mockReturnValue(unreadable)
    }
    return { file, read, change }
  }

  it('does not import a file that was changed after it was checked', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek/impor')
    const { file, change } = changing()
    const input = await screen.findByLabelText(t('import.file'))
    fireEvent.change(input, { target: { files: [file] } })
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })
    change()
    fireEvent.click(run)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t('file.changed'))
    expect(alert.parentElement).toBe(run.parentElement)
    expect(sent.map(({ dryRun }) => dryRun)).toEqual(['true'])
    expect(address()).toBe('/prospek/impor')
  })

  it('imports the file that was checked last, also if choosing it was no change', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    const [old, saved] = [changing(), changing()]
    const input = await screen.findByLabelText(t('import.file'))
    fireEvent.change(input, { target: { files: [old.file] } })
    old.change()
    click(t('import.check'))
    await waitFor(() => {
      expect(input).toHaveAccessibleDescription(t('file.changed'))
    })

    // The same name again, so the browser says nothing.
    Object.defineProperty(input, 'files', { configurable: true, value: [saved.file] })
    click(t('import.check'))
    fireEvent.click(await screen.findByRole('button', { name: 'Impor 203 prospek' }))
    await screen.findByRole('heading', { level: 1, name: t('import.done') })
    expect(old.read).toHaveBeenCalledTimes(1)
    expect(saved.read).toHaveBeenCalledTimes(2)
    expect(sent.map(({ dryRun }) => dryRun)).toEqual(['true', 'false'])
  })

  it('offers nothing to import while leads of the file are left, until another is chosen', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    await screen.findByRole('button', { name: 'Impor 203 prospek' })
    server.use(
      http.post(importsUrl, () =>
        HttpResponse.json(
          { title: 'Conflict', status: 409, imported_file: { import_id: id, leads_left: 1 } },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    click(t('import.check'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('import.repeated', { count: 1 }))
    expect(screen.queryByRole('button', { name: /^Impor/ })).not.toBeInTheDocument()

    await choose()
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('does not blame a file whose leads are all known', async () => {
    fake.signedInBefore()
    server.use(
      http.post(importsUrl, () =>
        HttpResponse.json({ ...preview, ok_rows: 0, error_rows: 0, errors: [] }),
      ),
    )
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    expect(await screen.findByText(t('import.allKnown'))).toBeInTheDocument()
  })

  it('shows a failed import next to its button', async () => {
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })
    server.use(http.post(importsUrl, () => problem(500)))
    fireEvent.click(run)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t('failure.server'))
    expect(alert.parentElement).toBe(run.parentElement)
  })

  it('says what to do with a file that takes too long', async () => {
    const tooLong = () => problem(422, [{ field: 'file', code: 'took_too_long', message: '' }])
    fake.signedInBefore()
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })
    server.use(http.post(importsUrl, tooLong))
    fireEvent.click(run)
    expect(await screen.findByRole('alert')).toHaveTextContent(t('file.took_too_long'))

    click(t('import.check'))
    await waitFor(() => {
      expect(screen.getByLabelText(t('import.file'))).toHaveAccessibleDescription(
        t('file.took_too_long'),
      )
    })
  })

  it('asks to try again when other imports are in the way', async () => {
    fake.signedInBefore()
    server.use(http.post(importsUrl, () => problem(503, undefined, { 'Retry-After': '10' })))
    renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.busy'))
  })

  it('keeps the preview when the import has to wait for others', async () => {
    fake.signedInBefore()
    const { address } = renderApp('/prospek/impor')
    await choose()
    click(t('import.check'))
    const run = await screen.findByRole('button', { name: 'Impor 203 prospek' })
    server.use(
      http.post(importsUrl, () => problem(503, undefined, { 'Retry-After': '10' }), { once: true }),
    )
    fireEvent.click(run)
    expect(await screen.findByRole('alert')).toHaveTextContent(t('failure.busy'))

    click('Impor 203 prospek')
    await screen.findByRole('heading', { level: 1, name: t('import.done') })
    expect(address()).toBe(`/prospek/impor/${id}`)
  })

  it.each([
    [203, t('import.openImported'), `/prospek?import_id=${id}`],
    [0, t('import.openLeads'), '/prospek'],
  ])('that added %d links to those leads, if any', async (ok_rows, name, href) => {
    fake.signedInBefore()
    server.use(http.get(`${importsUrl}/${id}`, () => HttpResponse.json({ ...done, ok_rows })))
    renderApp(`/prospek/impor/${id}`)
    expect(await screen.findByRole('link', { name })).toHaveAttribute('href', href)
  })

  it('is not for viewers', async () => {
    fake.signedInBefore({ ...owner, role: 'viewer' })
    renderApp('/prospek/impor')
    expect(await screen.findByText(t('import.forbidden'))).toBeInTheDocument()
    expect(screen.queryByLabelText(t('import.file'))).not.toBeInTheDocument()
  })
})

describe('deleting the leads of an import', () => {
  const left = { ...done, leads_left: 203, leads_worked_on: 0 }
  let deleted: number
  // What the server says now, which can be more than when the page was opened.
  let now: ImportJob
  const open = (job: ImportJob, me = owner) => {
    now = job
    deleted = 0
    fake.signedInBefore(me)
    server.use(
      http.get(`${importsUrl}/${id}`, () => HttpResponse.json(now)),
      http.delete(`${importsUrl}/${id}/leads`, () => {
        deleted += 1
        now = { ...now, leads_left: 0, leads_worked_on: 0 }
        return HttpResponse.json({ deleted: 203 })
      }),
    )
    renderApp(`/prospek/impor/${id}`)
  }

  it('asks with the numbers of this moment, and says what happened', async () => {
    open(left)
    const button = await screen.findByRole('button', { name: t('import.deleteLeads') })
    now = { ...left, leads_worked_on: 12 }
    fireEvent.click(button)
    const question = await screen.findByRole('group', { name: 'Hapus 203 prospek dari impor ini?' })
    expect(question).toHaveTextContent('12 di antaranya sudah dipindahkan tahapnya')
    expect(question).toHaveTextContent(t('import.deleteWarning'))
    expect(deleted).toBe(0)
    fireEvent.click(within(question).getByRole('button', { name: 'Hapus 203 prospek' }))

    expect(
      await screen.findByText('203 prospek dihapus. Berkas yang sama bisa diimpor lagi.'),
    ).toBeInTheDocument()
    expect(await screen.findByText(t('import.allGone'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('import.deleteLeads') })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: t('import.openImported') })).not.toBeInTheDocument()
    expect(deleted).toBe(1)
  })

  it('does not mention work nobody did, and does nothing when it is called off', async () => {
    open(left)
    fireEvent.click(await screen.findByRole('button', { name: t('import.deleteLeads') }))
    const question = await screen.findByRole('group', { name: 'Hapus 203 prospek dari impor ini?' })
    expect(question).not.toHaveTextContent('di antaranya')
    fireEvent.click(within(question).getByRole('button', { name: t('action.cancel') }))
    expect(question).not.toBeInTheDocument()
    expect(deleted).toBe(0)
  })

  it('keeps everything when it fails', async () => {
    open(left)
    server.use(http.delete(`${importsUrl}/${id}/leads`, () => problem(503)))
    fireEvent.click(await screen.findByRole('button', { name: t('import.deleteLeads') }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus 203 prospek' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('import.deleteLeads') })).toBeInTheDocument()
  })

  it('is not offered by a server that cannot do it yet', async () => {
    open(done)
    await screen.findByText(/november\.csv/)
    expect(screen.queryByRole('button', { name: t('import.deleteLeads') })).not.toBeInTheDocument()
    expect(screen.queryByText(t('import.allGone'))).not.toBeInTheDocument()
  })

  it('is not for viewers', async () => {
    open(left, { ...owner, role: 'viewer' })
    expect(await screen.findByText(t('import.forbidden'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('import.deleteLeads') })).not.toBeInTheDocument()
  })
})

describe('messages', () => {
  it('writes a report a spreadsheet can open', () => {
    expect(reportCsv(preview)).toBe(
      '\ufeff"Baris ke-";"Kolom";"Masalah"\r\n' +
        '17;"source";"Sumber dengan nama ini belum ada."\r\n' +
        '88;"won_at";"Lebih awal dari tahap sebelumnya."\r\n',
    )
  })

  it('says in the report of an import that a name was missing then', () => {
    expect(reportCsv(done)).toContain(t('problem.unknown_source_then'))
  })

  it('knows nothing about other objections', () => {
    expect(fileProblem([])).toBeUndefined()
    expect(fileProblem([{ field: 'file', code: 'no_rows' }])).toBe(t('file.no_rows'))
  })
})
