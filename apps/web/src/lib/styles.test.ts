import { describe, expect, it } from 'vitest'
import { ROOM_STYLES, styleFor } from './styles'

describe('room styles', () => {
  const warm = ROOM_STYLES.find((s) => s.id === 'warm')!
  it('gives living rooms the main floor and wet rooms a floor that takes water', () => {
    expect(styleFor(warm, 'bedroom')).toEqual({ floor: 'parquet', wallColor: warm.wall })
    expect(styleFor(warm, 'bathroom')?.floor).toBe('tile_pattern')
  })
  it('leaves garages and outdoor areas alone', () => {
    expect(styleFor(warm, 'garage')).toBeNull()
    expect(styleFor(warm, 'outdoor')).toBeNull()
  })
})
