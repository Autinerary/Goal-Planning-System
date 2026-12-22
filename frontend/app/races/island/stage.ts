import type { Area } from '@/lib/island3d/scene'

/**
 * What the island's card (IslandView.tsx) asks of whichever drawing is showing: the flat map (IslandMap.tsx) or 3D
 * (Island3D.tsx). Both take the same requests, so the card works the same with either.
 */
export interface StageHandle {
  /** The stage's size, and the part of it the card and buttons leave free. */
  setArea(area: Area, width: number, height: number): void
  flyTo(isle: number): void
  zoom(factor: number): void
  /** A step's card opened: show the step (in 3D, `walk` sends the hare there too). */
  showSite(site: number, walk: boolean): void
  /** An agent's card opened: show its robot, wherever it's working. */
  showAgent(agent: number, walk: boolean): void
  /** Back to an island, from wherever the view has gone. */
  backTo(isle: number): void
  focusSurface(): void
}
