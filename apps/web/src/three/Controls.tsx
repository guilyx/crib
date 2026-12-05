import { useEffect, useRef, type ComponentRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { useStore } from '../store/useStore'
import { floorHeightAt, levelFrame, wallLength, wallPoint } from '../lib/geometry'
import type { Level } from '../lib/types'

/** Shared input state written by the on-screen joystick / touch-look overlay. */
export const input = {
  move: { x: 0, y: 0 }, // -1..1 (strafe, forward)
  look: { dx: 0, dy: 0 }, // accumulated pixels since last frame
  keys: new Set<string>(),
  run: false,
}

const EYE = 1.62
const RADIUS = 0.28

function blocked(level: Level, x: number, z: number, y: number): boolean {
  for (const w of level.walls) {
    const L = wallLength(w)
    const dx = w.to[0] - w.from[0], dz = w.to[1] - w.from[1]
    const ux = dx / L, uz = dz / L
    const px = x - w.from[0], pz = z - w.from[1]
    const along = px * ux + pz * uz
    if (along < -RADIUS || along > L + RADIUS) continue
    const across = Math.abs(-px * uz + pz * ux)
    if (across > w.thickness / 2 + RADIUS) continue
    // passable openings (doors etc. with sill 0)
    const pass = level.openings.some((o) => o.wall === w.id && o.sill < 0.3 && ['door', 'french', 'garage', 'hatch'].includes(o.type)
      && Math.abs(along - o.offset) < o.width / 2 - 0.05 && y - level.elevation < o.height)
    if (!pass) return true
  }
  return false
}

export function FirstPersonControls() {
  const { camera, gl } = useThree()
  const plan = useStore((s) => s.plan)
  const spawn = useStore((s) => s.spawn)
  const yaw = useRef(0), pitch = useRef(0)
  const pos = useRef(new THREE.Vector3())
  const vy = useRef(0)
  const levelRef = useRef(useStore.getState().levelId)

  useEffect(() => {
    if (!spawn) return
    pos.current.set(...spawn.position)
    yaw.current = spawn.yaw
    pitch.current = 0
    levelRef.current = spawn.level
    useStore.setState({ levelId: spawn.level })
    camera.position.copy(pos.current)
    camera.rotation.set(0, spawn.yaw, 0, 'YXZ')
  }, [spawn, camera])

  useEffect(() => {
    const el = gl.domElement
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement === el) { input.look.dx += e.movementX; input.look.dy += e.movementY }
    }
    const onClick = () => { if (!('ontouchstart' in window) && document.pointerLockElement !== el) el.requestPointerLock?.() }
    const onLock = () => useStore.setState({ pointerLocked: document.pointerLockElement === el })
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (down) input.keys.add(e.code); else input.keys.delete(e.code)
      input.run = e.shiftKey
      if (down && e.code === 'KeyF') useStore.setState((st) => ({ fly: !st.fly }))
    }
    // touch look: drag anywhere on the canvas (joystick overlay stops propagation)
    let last: { x: number; y: number } | null = null
    const onTouchStart = (e: TouchEvent) => { const t = e.touches[e.touches.length - 1]; last = { x: t.clientX, y: t.clientY } }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[e.touches.length - 1]
      if (last) { input.look.dx += (t.clientX - last.x) * 2.2; input.look.dy += (t.clientY - last.y) * 2.2 }
      last = { x: t.clientX, y: t.clientY }
    }
    const onTouchEnd = () => { last = null }
    const kd = onKey(true), ku = onKey(false)
    el.addEventListener('click', onClick)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('pointerlockchange', onLock)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('click', onClick)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('pointerlockchange', onLock)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      if (document.pointerLockElement === el) document.exitPointerLock()
      input.keys.clear()
    }
  }, [gl])

  useFrame((_, dt) => {
    if (!plan) return
    dt = Math.min(dt, 0.05)
    // look
    yaw.current -= input.look.dx * 0.0022
    pitch.current = Math.max(-1.4, Math.min(1.4, pitch.current - input.look.dy * 0.0022))
    input.look.dx = input.look.dy = 0
    // move
    const k = input.keys
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
    let s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    f += input.move.y; s += input.move.x
    const len = Math.hypot(f, s)
    if (len > 1) { f /= len; s /= len }
    const speed = (input.run ? 3.6 : 1.8) * dt
    const sy = Math.sin(yaw.current), cy = Math.cos(yaw.current)
    const dx = (-sy * f + cy * s) * speed
    const dz = (-cy * f - sy * s) * speed
    const level = plan.levels.find((l) => l.id === levelRef.current) ?? plan.levels[0]
    const p = pos.current
    const feetY = p.y - EYE
    const fly = useStore.getState().fly
    if (fly) {
      p.x += dx; p.z += dz
      p.y += ((k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') || k.has('KeyC') ? 1 : 0)) * speed
    } else {
      // slide along walls: try full move, then each axis
      const tryMove = (mx: number, mz: number) => {
        if (!blocked(level, p.x + mx, p.z + mz, feetY + 0.5)) { p.x += mx; p.z += mz; return true }
        return false
      }
      if (!tryMove(dx, dz) && !tryMove(dx, 0)) tryMove(0, dz) // slide along the wall
      // floor following (stairs act as ramps)
      const fh = floorHeightAt(plan, levelRef.current, p.x, p.z, feetY)
      if (fh.level !== levelRef.current) { levelRef.current = fh.level; useStore.setState({ levelId: fh.level }) }
      const targetY = fh.y + EYE
      const dy = targetY - p.y
      vy.current = dy * Math.min(1, dt * 12)
      p.y += vy.current
    }
    camera.position.copy(p)
    camera.rotation.set(0, 0, 0, 'YXZ')
    camera.rotation.y = yaw.current
    camera.rotation.x = pitch.current
    ;(window as unknown as { __cribDebug?: string }).__cribDebug = `cam ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} yaw ${yaw.current.toFixed(2)} lvl ${levelRef.current} fly ${fly}`
  })
  return null
}

export function OrbitView() {
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const { camera } = useThree()
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const aimed = useRef<{ level: string; at: THREE.Vector3 } | null>(null)
  useEffect(() => {
    const ctl = controls.current
    if (!plan || !ctl) return
    const l = plan.levels.find((x) => x.id === levelId) ?? plan.levels[0]
    const { center, radius } = levelFrame(plan, l)
    const aim = new THREE.Vector3(center[0], l.elevation + 1, center[1])
    // Re-aim on a new level or when the drawing is somewhere else (a generated plan), not on
    // every small edit: a pivot that jumps under the mouse is worse than a slightly stale one.
    const last = aimed.current
    const fresh = !last || last.level !== l.id || last.at.distanceTo(aim) > Math.max(2, radius / 2)
    if (fresh) { ctl.target.copy(aim); aimed.current = { level: l.id, at: aim } }
    const cam = camera as THREE.PerspectiveCamera
    const half = Math.min(cam.fov / 2, THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect)))
    const fit = (radius / Math.sin(THREE.MathUtils.degToRad(half))) * 1.05
    if (fresh || camera.position.distanceTo(ctl.target) > fit * 3 || camera.position.y < l.elevation) {
      camera.position.copy(ctl.target).addScaledVector(new THREE.Vector3(0.45, 0.72, 0.62).normalize(), fit)
      camera.lookAt(ctl.target)
      ctl.update()
    }
  }, [plan, levelId, camera])
  return <OrbitControls ref={controls} makeDefault maxPolarAngle={Math.PI / 2 - 0.02} minDistance={1.5} maxDistance={60} enableDamping dampingFactor={0.12} />
}

export { wallPoint }
