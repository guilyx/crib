// Movement input shared by the 3D walk controls and the on-screen joystick (which must not pull
// the 3D engine into the first download just to write a few numbers).
/** Shared input state written by the on-screen joystick / touch-look overlay. */
export const input = {
  move: { x: 0, y: 0 }, // -1..1 (strafe, forward)
  look: { dx: 0, dy: 0 }, // accumulated pixels since last frame
  keys: new Set<string>(),
  run: false,
}
