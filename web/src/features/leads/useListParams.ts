import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router'

export type ChangeParams = (next: (current: URLSearchParams) => URLSearchParams) => URLSearchParams

// The filters and the order in the address of the list, and one way to change them.
//
// The address is a moment ahead of the page. A second click in that moment must not
// bring back what the first one took away, also when the page catches up between the two:
// what it then shows is older than what was asked for last.
export function useListParams(): { params: URLSearchParams; change: ChangeParams } {
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  const ahead = useRef<string[]>([])
  useEffect(() => {
    const seen = ahead.current.indexOf(params.toString())
    // Not from here, such as the back button, so nothing asked for before still counts.
    ahead.current = seen === -1 ? [] : ahead.current.slice(seen + 1)
    if (ahead.current.length === 0) latest.current = params
  }, [params])

  const change: ChangeParams = (next) => {
    latest.current = next(latest.current)
    ahead.current.push(latest.current.toString())
    setParams(latest.current, { replace: true, preventScrollReset: true })
    return latest.current
  }
  return { params, change }
}
