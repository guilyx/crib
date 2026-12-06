import { describe, expect, it } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { PlanView } from './PlanView'
import { useStore } from '../store/useStore'
import { sampleDesign, samplePlan } from '../lib/sample'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('plan view', () => {
  it('keeps its hooks in the same order whether or not a project is loaded yet', async () => {
    const plan = samplePlan('s', 'S')
    useStore.setState({ plan: null })
    const el = document.body.appendChild(document.createElement('div'))
    const root = createRoot(el)
    const errors: unknown[] = []
    const log = console.error
    console.error = (...a: unknown[]) => { errors.push(a) }
    try {
      await act(async () => root.render(createElement(PlanView)))
      // the project arrives after the first render, as it does when the 3D view hands over to the plan
      await act(async () => useStore.setState({ plan, design: sampleDesign(), levelId: plan.levels[0].id }))
      expect(el.querySelector('svg[aria-label]')).not.toBeNull()
      await act(async () => useStore.setState({ plan: null }))
      await act(async () => useStore.setState({ plan }))
    } finally {
      console.error = log
      root.unmount()
    }
    expect(errors).toEqual([])
  })
})
