import { useEffect } from 'react'

/** An unlisted page: sets the tab title and asks search engines not to index it while it is mounted. */
export function useUnlisted(title) {
  useEffect(() => {
    const before = document.title
    document.title = title
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow'
    document.head.appendChild(m)
    return () => { document.title = before; m.remove() }
  }, [title])
}
