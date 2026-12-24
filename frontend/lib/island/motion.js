// The Path, walkthrough and Races use the same little articulated characters.
// Bake once per joint. Walking never rewrites vertices or allocates geometry.
import { Box3, Matrix4 } from 'three'
import { Kit, TAU } from './kit.js'

/** Keep the drawing in the model's coordinates, but rotate it around a joint. */
export function joint(kit, name, x, y, z) {
  const mesh = kit.bake(name, {cast:false})
  mesh.geometry.translate(-x,-y,-z)
  mesh.position.set(x,y,z)
  return mesh
}

export function turnToward(from, to, seconds) {
  const delta = Math.atan2(Math.sin(to-from), Math.cos(to-from))
  return from + delta * (1-Math.exp(-18*seconds))
}

// Only distance actually travelled advances the feet. Limit cadence on long
// automatic routes, and ease into and out of a stride, even on key release.
export class Stride {
  phase = 0
  weight = 0
  swing = 0
  lift = 0
  advance(distance, seconds) {
    if (!seconds) this.weight = 0
    else if (distance > .0001) {
      this.weight = Math.min(1,this.weight + seconds*12)
      this.phase = (this.phase + Math.min(distance*TAU/1.64,seconds*16)) % TAU
    } else this.weight = Math.max(0,this.weight - seconds*9)
    if (!this.weight) this.phase = 0
    this.swing = Math.sin(this.phase)*this.weight
    this.lift = Math.cos(this.phase)*this.weight
  }
}

/** A short shin and boot pivot together. The returning foot lifts while the
 * other rolls along the ground; account for the sole's radius as it tips. */
export function legPair(body, name, [x,y,z], [rx,ry,rz], paint, reach) {
  const legs = [-1,1].map(side => {
    const k = new Kit()
    k.beam([0,0,-.04],[0,.34,-.06],rx*.58,paint,rx*.72)
    k.ball(0,0,0,rx,ry,rz,paint)
    const leg = k.bake(`${name} · ${side < 0 ? 'left' : 'right'}`,{cast:false})
    leg.position.set(side*x,y,z)
    body.add(leg)
    return leg
  })
  return (swing, lift) => {
    const angle = -swing*reach/.36
    const sole = Math.hypot(ry*Math.cos(angle),rz*Math.sin(angle))
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, leg = legs[i]
      leg.rotation.x = side*angle
      leg.position.z = z + side*reach*swing
      leg.position.y = y + (sole-ry) + Math.max(0,side*lift)**2*reach*.66
    }
  }
}

// Include the moving boots, tools and ears, not just the parent torso, when
// framing Walk and reserving space for the HTML controls over the scene.
const transform = new Matrix4(), part = new Box3()
export function projectedBounds(actor, view, bounds) {
  bounds.makeEmpty()
  actor.traverseVisible(mesh => {
    if (!mesh.isMesh) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    transform.multiplyMatrices(view,mesh.matrixWorld)
    bounds.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(transform))
  })
  return bounds
}