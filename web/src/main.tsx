import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app/App'
import './styles/base.css'

const root = document.getElementById('root')
if (root === null) {
  throw new Error('index.html is missing #root')
}

// DEV is false at build time, which drops the import from the bundle.
const Styleguide = import.meta.env.DEV
  ? lazy(() => import('./features/styleguide/Styleguide'))
  : null
const showStyleguide = window.location.pathname === '/styleguide'

createRoot(root).render(
  <StrictMode>
    {Styleguide !== null && showStyleguide ? (
      <Suspense>
        <Styleguide />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
