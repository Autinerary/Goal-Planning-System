/**
 * Touch, mouse and keys for the island, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html). A touch
 * may be a walk, an orbit or a pinch, but never two of them. The keys only act while the island has focus, and never
 * inside a form field or the card.
 *
 *   W A S D      walk                  Arrow keys   turn the view
 *   + / -        zoom                  Home         back to the overview
 *   Enter        open what you're next to, or your step
 *   Escape       close the card, or leave Walk
 */
import type { IslandScene } from './scene'

export interface ControlsUI {
  onEnter(): void
  onEscape(): boolean
  onTouch(): void
}

export function controls(world: IslandScene, ui: ControlsUI, signal: AbortSignal) {
  const canvas = world.canvas
  const pointers = new Map<number, { x: number; y: number }>()
  let dragged = false
  let origin: { x: number; y: number } | null = null
  const distance = () => {
    const [a, b] = Array.from(pointers.values())
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointers.size >= 2) return
    canvas.setPointerCapture(e.pointerId)
    canvas.focus({ preventScroll: true })
    ui.onTouch()
    const point = { x: e.clientX, y: e.clientY }
    if (!pointers.size) { origin = point; dragged = false } else dragged = true
    pointers.set(e.pointerId, point)
  }, { signal })
  canvas.addEventListener('pointermove', (e) => {
    const old = pointers.get(e.pointerId)
    if (!old) return
    const at = { x: e.clientX, y: e.clientY }
    if (pointers.size === 2) {
      const before = distance()
      pointers.set(e.pointerId, at)
      if (before > 5) {
        const [a, b] = Array.from(pointers.values())
        const r = canvas.getBoundingClientRect()
        world.zoom(distance() / before, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top)
      }
      return
    }
    if (!dragged && origin && Math.hypot(origin.x - at.x, origin.y - at.y) < 5) return
    dragged = true
    canvas.classList.add('dragging')
    world.turn((5.5 * (at.x - old.x)) / Math.max(520, world.w), (3.2 * (at.y - old.y)) / Math.max(440, world.h))
    pointers.set(e.pointerId, at)
  }, { signal })
  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    if (!pointers.size) {
      canvas.classList.remove('dragging')
      if (e.type === 'pointerup' && !dragged) {
        const r = canvas.getBoundingClientRect()
        world.tap(e.clientX - r.left, e.clientY - r.top)
      }
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, release, { signal })
  canvas.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return
    e.preventDefault()
    const amount = e.deltaY * (e.deltaMode === 1 ? 14 : 1)
    const r = canvas.getBoundingClientRect()
    world.zoom(Math.exp(-Math.sign(amount) * Math.min(Math.abs(amount) * 0.0015, 0.34)), e.clientX - r.left, e.clientY - r.top)
  }, { passive: false, signal })
  canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
    const key = e.key.toLowerCase()
    if (key === 'escape') {
      if (!ui.onEscape() && world.following) world.setFollow(false)
      return
    }
    if (key === 'enter' || key === ' ') ui.onEnter()
    else if ('wasd'.includes(key) && key.length === 1) world.moveKey(key, true)
    else if (key === 'arrowleft' || key === 'arrowright') world.turn(key === 'arrowright' ? -0.115 : 0.115, 0)
    else if (key === 'arrowup' || key === 'arrowdown') world.turn(0, key === 'arrowup' ? 0.074 : -0.074)
    else if (key === 'home') world.setFollow(false)
    else if (key === '+' || key === '=' || key === '-') world.zoom(key === '-' ? 0.85 : 1 / 0.85)
    else return
    e.preventDefault()
  }, { signal })
  window.addEventListener('keyup', (e) => world.moveKey(e.key.toLowerCase(), false), { signal })
  canvas.addEventListener('blur', () => world.stop(), { signal })
  window.addEventListener('blur', () => world.stop(), { signal })
  document.addEventListener('visibilitychange', () => { if (document.hidden) world.stop() }, { signal })
}
