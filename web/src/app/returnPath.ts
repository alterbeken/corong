const parameter = 'ke'

export function signInPath(returnTo: string): string {
  if (returnTo === '/') return '/masuk'
  return `/masuk?${new URLSearchParams({ [parameter]: returnTo }).toString()}`
}

// The parameter can come from a link someone else wrote, so it may only point
// at a page of this app.
export function returnPath(search: URLSearchParams): string {
  const value = search.get(parameter)
  const { origin } = window.location
  if (value === null || !value.startsWith('/') || !URL.canParse(value, origin)) return '/'

  const url = new URL(value, origin)
  const path = url.pathname + url.search + url.hash
  // "/.//example.com" stays on this origin as a URL, but its path alone would
  // be read as another host.
  return url.origin === origin && !path.startsWith('//') ? path : '/'
}
