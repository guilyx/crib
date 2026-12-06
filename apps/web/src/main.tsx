import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './index.css'
import App from './App'
import { useStore } from './store/useStore'
import { effectiveLevel } from './lib/structure'

// start fetching the 3D view now, in parallel with the interface, rather than when it is first shown
void import('./three/Scene')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// handy for headless testing and debugging from the console
;(window as unknown as { __cribStore?: unknown }).__cribStore = useStore
;(window as unknown as { __cribEff?: unknown }).__cribEff = (levelId: string) => {
  const s = useStore.getState()
  return s.plan ? effectiveLevel(s.plan, s.design, levelId) : null
}

// offline and installable: the built app registers its service worker (the dev server does not)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}))
}
