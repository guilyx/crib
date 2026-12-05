import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './index.css'
import App from './App'
import { useStore } from './store/useStore'
import { effectiveLevel } from './lib/structure'
import { Vector3 } from 'three'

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
;(window as unknown as { __cribVec3?: unknown }).__cribVec3 = (x: number, y: number, z: number) => new Vector3(x, y, z)
