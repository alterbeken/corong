import { useCallback, useState } from 'react'

// Far enough that whoever scrolls at a normal pace does not see it load.
const margin = '300px'

// For what is expensive to load and often never scrolled to. near turns true once the
// element with the ref is almost on the screen, and stays true.
export function useNearScreen() {
  const [near, setNear] = useState(() => !('IntersectionObserver' in window))
  const ref = useCallback((element: Element | null) => {
    if (element === null || !('IntersectionObserver' in window)) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return
        setNear(true)
        observer.disconnect()
      },
      { rootMargin: margin },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])
  return { near, ref }
}
