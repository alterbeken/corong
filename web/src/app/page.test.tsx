import { render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { expect, it } from 'vitest'

import { t } from '../lib/i18n'
import { page, PageCodeError } from './page'
import { LoadFailed } from './StatusPages'

it('offers another try when the code of a page does not arrive', async () => {
  const load = page(() => Promise.reject(new TypeError('Failed to fetch')))
  await expect(load()).rejects.toBeInstanceOf(PageCodeError)

  const router = createMemoryRouter([
    { path: '/', lazy: load, ErrorBoundary: LoadFailed, HydrateFallback: () => null },
  ])
  render(<RouterProvider router={router} />)
  expect(await screen.findByRole('heading', { name: t('loadFailed.title') })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: t('action.retry') })).toBeInTheDocument()
})
