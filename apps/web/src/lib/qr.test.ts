import { describe, expect, it } from 'vitest'
import { qrMatrix } from './qr'

// Decoded by OpenCV's QRCodeDetector when it was written; any change to the encoder must keep it.
const LAN_URL = [
  '1111111011010010001111111',
  '1000001010110010101000001',
  '1011101000100110001011101',
  '1011101011001101101011101',
  '1011101001001001001011101',
  '1000001000101010101000001',
  '1111111010101010101111111',
  '0000000010100001000000000',
  '1011011101101001001001011',
  '1111010010001010000000010',
  '1010111010011110101010000',
  '0011110100110110001101100',
  '1110001101011101101110111',
  '0100000000111111001010001',
  '0111001011010010100000110',
  '1000100111110010101001001',
  '0010111111101011111111111',
  '0000000010100000100010001',
  '1111111010000110101011111',
  '1000001011110110100010000',
  '1011101001100110111110010',
  '1011101011000001001110111',
  '1011101010100010011011110',
  '1000001001011111011010100',
  '1111111010110001000111111',
]

describe('qrMatrix', () => {
  it('encodes a LAN address exactly as a scanner-verified symbol', () => {
    const m = qrMatrix('http://10.0.0.5:5173/').map((r) => r.map((c) => (c ? 1 : 0)).join(''))
    expect(m).toEqual(LAN_URL)
  })

  it('grows with the text: 21 modules for version 1, 57 for version 10', () => {
    expect(qrMatrix('hi')).toHaveLength(21)
    expect(qrMatrix('y'.repeat(200))).toHaveLength(57)
    expect(() => qrMatrix('z'.repeat(300))).toThrow()
  })
})
