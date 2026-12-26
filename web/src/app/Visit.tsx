import { useState } from 'react'
import { Outlet, useLocation } from 'react-router'

// Around every page. It is there from the first one of a visit on, also if an old address or
// a missing session led to another one, and tells the pages which one that was.
export function Visit() {
  const { key } = useLocation()
  const [first] = useState(key)
  return <Outlet context={first} />
}
