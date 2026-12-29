import { useEffect } from 'react'

const APP_NAME = 'Daloy'

// Names the browser tab after what is on screen, e.g. "Mag-log in · Daloy".
// Back to just the app's name when that screen goes away.
export function usePageTitle(title) {
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`
    return () => {
      document.title = APP_NAME
    }
  }, [title])
}
