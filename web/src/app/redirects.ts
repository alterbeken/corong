import { replace, type RouteObject } from 'react-router'

// Addresses from before the pages were put together, in links and bookmarks people have kept.
const moved = {
  '/corong': '/',
  '/perbandingan': '/asal-prospek',
  '/kecepatan': '/respons',
  '/waktu': '/respons',
  '/sumber': '/pengaturan/sumber',
  '/impor': '/prospek/impor',
}

// What comes after the ? stays as it is. Replaced, or the back button would lead here and
// forward again. Without asking for a session: the new address does that, and remembers itself
// for after the sign-in. Nothing is ever drawn at the old one, so its element is null.
const to = (request: Request, path: string) => replace(path + new URL(request.url).search)

export const redirects: RouteObject[] = [
  ...Object.entries(moved).map(([path, target]) => ({
    path,
    element: null,
    loader: ({ request }: { request: Request }) => to(request, target),
  })),
  {
    path: '/impor/:importId',
    element: null,
    loader: ({ request, params }) =>
      to(request, `/prospek/impor/${encodeURIComponent(params.importId ?? '')}`),
  },
]
