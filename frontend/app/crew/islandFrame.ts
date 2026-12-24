import type { Area } from '@/lib/island3d/scene'

const whole = (rect: DOMRect): Area => ({ x: 0, y: 0, w: rect.width, h: rect.height })

/** Path and both Races drawings use CSS pixels, relative to their own surface. */
export function islandFrame(container: HTMLElement, free?: Area) {
  const stage = container.getBoundingClientRect()
  const normal = { width: stage.width, height: stage.height, area: free ?? whole(stage) }
  const panel = document.querySelector('dialog.crew-room[open]')
  if (!panel) return normal
  const lens = container.querySelector<HTMLElement>('.island-lens[data-speaker]')
  if (!lens) return normal

  const sheet = panel.getBoundingClientRect()
  const nav = Math.max(0, document.querySelector('.trail-nav')?.getBoundingClientRect().bottom ?? 0)
  const available = (rect: DOMRect, a: Area) => {
    const y = Math.max(a.y, nav - rect.top)
    const h = Math.max(0, Math.min(innerHeight - rect.top, a.y + a.h) - y)
    const beside = Math.max(0, Math.min(a.w, sheet.left - rect.left - a.x - 8))
    const above = Math.max(0, Math.min(h, sheet.top - rect.top - y - 8))
    return beside * h > a.w * above ? { x: a.x, y, w: beside, h } : { x: a.x, y, w: a.w, h: above }
  }

  // Choosing a robot from the roster can scroll the island right off screen.
  // Decide from the original slot, never from the portrait we just resized.
  const area = available(stage, normal.area)
  lens.toggleAttribute('data-docked', area.w < 280 || area.h < 200)
  if (getComputedStyle(lens).position === 'fixed') {
    const rect = lens.getBoundingClientRect()
    return { width: rect.width, height: rect.height, area: available(rect, whole(rect)) }
  }
  return area.w >= 90 && area.h >= 90 ? { ...normal, area } : normal
}