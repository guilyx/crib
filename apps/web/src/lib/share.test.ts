import { describe, expect, it } from 'vitest'
import { decodeShare, encodeShare, shareUrl, sharedIn } from './share'
import { sampleDesign, samplePlan } from './sample'

describe('share links', () => {
  const plan = { ...samplePlan('s', 'Chez nous'), drawings: [{ id: 'd', name: 'agence', file: 'plans/a.png' }] }
  const design = { ...sampleDesign(), savedAt: 123 }

  it('round-trips a project through the URL fragment', async () => {
    const url = await shareUrl({ plan, design }, 'https://crib.example/app/')
    expect(url.startsWith('https://crib.example/app/#share=')).toBe(true)
    const data = sharedIn(new URL(url).hash)!
    expect(data).toMatch(/^[\w-]+$/) // base64url: survives chat apps and mail clients
    const back = await decodeShare(data)
    expect(back.plan.levels).toEqual(plan.levels)
    const mm = (v: number) => Math.round(v * 1000) / 1000
    expect(back.design.items).toEqual(design.items.map((i) => ({ ...i, position: i.position.map(mm), rotationY: mm(i.rotationY) })))
    // files do not travel: the link holds data only
    expect(back.plan.drawings).toEqual([])
    expect(back.design.savedAt).toBeUndefined()
  })

  it('is short enough to paste anywhere', async () => {
    expect((await encodeShare({ plan, design })).length).toBeLessThan(4000)
  })

  it('rejects anything that is not a project', async () => {
    await expect(decodeShare('not-a-project')).rejects.toThrow()
    expect(sharedIn('#foo=1')).toBeNull()
  })
})
