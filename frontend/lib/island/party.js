// You lead in the yellow hood. Hare carries the plan; Turtle carries the
// compass. These are scenery characters, not other accounts or chat targets.
import { Box3, CircleGeometry, Matrix4, Mesh, MeshBasicMaterial } from 'three'
import { Kit, clamp } from './kit.js'
import { joint, legPair, projectedBounds, Stride, turnToward } from './motion.js'

const ink = '#292753', gold = '#ffbe37', violet = '#6952c2', cream = '#fff5d7'

function traveller() {
  const k = new Kit()
  k.drum(0,.67,0,.29,.46,.58,'#4b4d9b',12)
  k.drum(0,.424,0,.45,.47,.085,'#91ceff',12)
  k.ball(0,1.35,-.04,.566,.568,.52,gold)
  k.ball(0,1.32,.19,.535,.487,.365,'#ffdb7c')
  k.ball(0,1.31,.282,.468,.414,.33,ink)
  for (const side of [-1,1]) {
    k.ball(side*.168,1.32,.59,.042,.094,.038,cream)
  }
  k.ring(0,.935,0,.422,.094,violet)
  k.rock(0,.887,.48,.117,.151,.068,gold)
  k.box(.36,.775,-.408,.19,.62,.1,violet,.25,.69,-.47)
  k.box(0,.641,-.369,.55,.46,.207,'#834664')
  k.box(0,.773,-.47,.568,.213,.09,'#ba6672')
  k.rock(0,.686,-.546,.078,.094,.046,gold)
  // A wind feather on the hood makes the leader legible from behind, too.
  k.ball(.351,1.841,-.13,.093,.302,.076,cream,-.63,-.24)
  k.ball(.439,1.809,-.12,.094,.184,.067,'#a2d6ff',-1.1,-.24)
  const body = k.bake('You · trail guide',{cast:false})
  const step = legPair(body,'Boot',[.19,.16,.075],[.169,.155,.248],ink,.25)
  const arms = [-1,1].map(side => {
    k.ball(side*.394,.683,.021,.137,.279,.176,'#f29a34',side*.29)
    k.ball(side*.445,.488,.061,.128,.138,.131,ink)
    const arm = joint(k,side < 0 ? 'Left sleeve' : 'Right sleeve',side*.34,.87,0)
    body.add(arm)
    return arm
  })
  return Object.assign(body, { stride(swing, lift) {
    step(swing,lift)
    arms[0].rotation.x = -.76*swing
    arms[1].rotation.x = .76*swing
  } })
}

function turtle() {
  const k = new Kit(), mint = '#74e0bb', shell = '#157589'
  k.ball(0,.393,-.115,.529,.33,.572,'#ffe4a0')
  k.ball(0,.544,-.136,.546,.463,.589,shell)
  k.ring(0,.438,-.135,.533,.061,'#ffc857')
  for (let i = 0; i < 6; i++) {
    k.at(0,.56,-.135,i*Math.PI/3,1,b => {
      b.rock(0,.164,.404,.228,.224,.136,i%2 ? '#259ea4' : '#39b2ac',0,-.1)
    })
  }
  k.drum(0,1,-.132,.26,.29,.056,'#ffe09a',8)
  k.drum(0,1.038,-.132,.214,.228,.034,ink,8)
  k.tri([0,1.06,.052],[-.069,1.06,-.134],[.069,1.06,-.134],'#ff7951')
  k.tri([0,1.06,-.315],[-.069,1.06,-.134],[.069,1.06,-.134],cream)
  k.ball(0,.342,-.687,.108,.108,.197,mint)
  const body = k.bake('Turtle · compass keeper',{cast:false})
  k.ball(0,.555,.4,.243,.36,.226,mint)
  k.ball(0,.84,.526,.406,.381,.392,mint)
  k.ball(0,.721,.705,.34,.198,.227,'#ccf2c1')
  for (const side of [-1,1]) {
    k.ball(side*.183,.903,.862,.056,.076,.035,ink)
    k.ball(side*.18-.012,.926,.895,.015,.019,.009,'#fffdf4')
    k.ball(side*.276,.781,.831,.059,.032,.018,'#ffac8e')
    k.beam([0,.712,.935],[side*.073,.737,.932],.013,ink)
  }
  const head = joint(k,'Turtle · head',0,.49,.34)
  body.add(head)
  const front = legPair(body,'Front foot',[.347,.19,.238],[.152,.185,.193],mint,.155)
  const back = legPair(body,'Back foot',[.347,.19,-.436],[.152,.185,.193],mint,.155)
  return Object.assign(body, { stride(swing, lift) {
    front(swing,lift)
    back(-swing,-lift)
    head.rotation.y = .14*swing
    head.rotation.x = -.1*Math.abs(lift)
  } })
}

function shadow(scene, radius) {
  const mesh = new Mesh(new CircleGeometry(radius,24), new MeshBasicMaterial({
    color:0x3e3268, transparent:true, opacity:.25, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2,
  }))
  mesh.rotation.x = -Math.PI/2
  mesh.scale.y = .73
  scene.add(mesh)
  return mesh
}

// Follow the deck profile between grid points. A straight interpolation can
// cut a corner off a curved bank, or leave the traveller floating over a step.
export function walkPoint(paths, a, b, t) {
  const x = a[0] + (b[0]-a[0])*t, z = a[2] + (b[2]-a[2])*t
  const y = paths.height(x,z)
  if (Number.isFinite(y) && Math.abs(y - (a[1]+(b[1]-a[1])*t)) <= .28) return [x,y,z]
  return t < .5 ? a : b
}

// Test the whole segment. Two nearby points can be on opposite sides of a
// gap, or one can be on the stairs and the other on the deck underneath.
function across(paths, [x,y,z], u, v, rise = .28) {
  const n = Math.max(1,Math.ceil(Math.hypot(u-x,v-z)/.2))
  for (let i = 1; i <= n; i++) {
    const h = paths.height(x+(u-x)*i/n,z+(v-z)*i/n)
    if (!Number.isFinite(h) || Math.abs(y-h) > rise) return NaN
    y = h
  }
  return y
}

// Prefer a small adjustment to switching sides. The last ring leaves space
// for Turtle to follow Hare in single file on the steps and narrow bridges.
export function beside(paths, foot, angle, scale, free, other = null, previous = null) {
  const [x,,z] = foot
  let best = null, cost = Infinity, fallback = null
  for (const distance of [1.1, .92, 1.42, 1.78, 2.12]) {
    const radius = distance*scale
    for (let i = 0; i < 16; i++) {
      const a = angle + Math.ceil(i/2) * (i%2 ? 1 : -1) * Math.PI/8
      const dx = Math.cos(a)*radius, dz = Math.sin(a)*radius
      if (other && Math.hypot(x+dx-other[0],z+dz-other[2]) < .91*scale) continue
      const move = previous ? Math.hypot(x+dx-previous[0],z+dz-previous[2]) : 0
      const score = move + Math.abs(distance-1.1)*scale*.55
      if (score >= cost) continue
      const h = across(paths,foot,x+dx,z+dz)
      if (!Number.isFinite(h)) continue
      const point = [x+dx,h,z+dz]
      if (!free(point[0],point[2])) { fallback ??= point; continue }
      if (!previous || (distance === 1.1 && i === 0 && move < .25*scale)) return point
      best = point
      cost = score
    }
  }
  return best ?? fallback
}

const turns = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]
// At a busy landing, a free foothold can fall between a robot and the edge
// of the deck. Try nearby landings first; only a trapped or trailing friend
// needs a full stride. Build these offsets once, not on every frame.
const byDistance = ([x,z], [u,v]) => x*x+z*z - (u*u+v*v)
const offsets = []
for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
  const d = i*i+j*j
  if (d > 2 && d <= 18) offsets.push([i,j])
}
const fullStride = [...turns,...offsets.sort(byDistance)]
const sidestep = fullStride.filter(([i,j]) => i*i+j*j <= 8)

// A shoulder can suddenly change sides at the top of the stairs. Take a
// short step from the companion's own feet instead of snapping to that spot.
// Only the occasional tight turn needs a search, never the whole plan grid.
function aroundBend(paths, from, target, stride, open, behind) {
  const [x,,z] = from, [tx,,tz] = target
  if (Math.hypot(tx-x,tz-z) <= stride && open(tx,tz) && Number.isFinite(across(paths,from,tx,tz))) return target
  const first = behind || !open(x,z) ? fullStride : sidestep
  const queue = [{i:0,j:0,at:from,step:null}], seen = new Set(['0,0'])
  let closest = null, gap = Infinity
  for (let n = 0; n < queue.length && n < 192; n++) {
    const current = queue[n]
    for (const [di,dj] of n === 0 ? first : turns) {
      const i = current.i+di, j = current.j+dj, key = `${i},${j}`
      if (seen.has(key)) continue
      const u = x+i*.2, v = z+j*.2
      if (!open(u,v)) continue
      // The quarter-unit routing grid permits a .34 rise onto the bridge.
      const h = across(paths,current.at,u,v,.34)
      if (!Number.isFinite(h)) continue
      seen.add(key)
      const at = [u,h,v]
      const step = current.step ?? at
      const distance = Math.hypot(u-tx,v-tz)
      if (distance < .2) return step
      if (distance < gap) { gap = distance; closest = step }
      queue.push({i,j,at,step})
    }
  }
  return closest ?? (open(x,z) ? from : target)
}

// Project the articulated silhouettes at unit focal length. Reuse the
// scratch space; the two scenes can have different cameras and card layouts.
const lens = new Matrix4().makePerspective(-1,1,1,-1,1,100)
const view = new Matrix4(), box = new Box3(), bounds = new Box3()

export class TrailParty {
  constructor(scene, hare, scale = 1) {
    this.scale = scale
    this.traveller = traveller()
    this.hare = hare
    this.turtle = turtle()
    this.members = [this.traveller, this.hare, this.turtle]
    this.strides = this.members.map(() => new Stride())
    this.traveller.scale.setScalar(scale)
    this.hare.scale.setScalar(.73*scale)
    this.turtle.scale.setScalar(.94*scale)
    scene.add(this.traveller,this.turtle)
    this.shadows = [.48,.4,.55].map(r => shadow(scene,r*scale))
    this.reset()
  }
  get fresh() {
    return !this.feet
  }
  reset() {
    this.feet = null
    this.placed = false
    this.moving = false
  }
  // Stay centred on the leader until someone would leave the picture. On a
  // stair or a tight bend, shift the framing first, widening only if needed.
  walkView(camera, {x,y,w,h}, zoom) {
    view.multiplyMatrices(lens,camera.matrixWorldInverse)
    bounds.makeEmpty()
    for (const mesh of this.members) {
      if (!mesh.visible) continue
      mesh.updateWorldMatrix(true,true)
      bounds.union(projectedBounds(mesh,view,box))
    }
    const {min,max} = bounds
    const requested = Math.min(h*1.226,w*1.46)*Math.max(1,zoom)
    const focal = Math.min(requested,.88*w/(max.x-min.x),.88*h/(max.y-min.y))
    return {
      focal,
      cx:x+clamp(.5*w,.06*w-min.x*focal,.94*w-max.x*focal),
      cy:y+clamp(.54*h,.06*h+max.y*focal,.94*h+min.y*focal),
    }
  }
  // A late frame can span a bend. Follow the grid a quarter-cell at a time,
  // keeping the last safe formation rather than combining two big sidesteps.
  walk(paths, journey, now, reduced, free) {
    const {path, index, start, duration} = journey
    const last = path.length - 1
    const point = at => {
      const i = Math.min(Math.floor(at),last-1)
      return walkPoint(paths,path[i],path[i+1],at-i)
    }
    let next = reduced ? last : index
    if (reduced) this.reset()
    else {
      const limit = Math.min(last, index + 2*this.scale, (now-start)*last/duration)
      const origin = this.feet
      while (next < limit) {
        const at = Math.min(limit, (Math.floor(next*4)+1)/4)
        const feet = this.formation(paths,point(at),free)
        // Always accept one sample so a narrow landing can't stall the walk.
        if (next > index && origin && feet.some((p,i) => {
          const q = origin[i]
          return p && q && Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]) > 1.1*this.scale
        })) break
        this.feet = feet
        next = at
      }
    }
    journey.index = next
    const n = Math.min(Math.floor(next),last-1)
    const a = path[n], ahead = path[Math.min(n+3,last)]
    return {foot:point(next), heading:Math.atan2(ahead[0]-a[0],ahead[2]-a[2]), done:next === last}
  }
  // Ground positions are independent of the drawing, including Hare's hop.
  formation(paths, foot, free) {
    const [x,,z] = foot
    const feet = [foot]
    const travel = this.feet ? Math.hypot(x-this.feet[0][0],z-this.feet[0][2]) : 0
    for (let i = 1; i <= 2; i++) {
      const other = feet[1]
      const pos = this.feet?.[i]
      const distance = pos ? Math.hypot(pos[0]-x,pos[2]-z) : Infinity
      const from = travel > 1.5*this.scale || distance > 4*this.scale ? null : pos
      const angle = from ? Math.atan2(from[2]-z,from[0]-x) : (i === 1 ? Math.PI+.15 : -.15)
      const open = (u,v) => free(u,v) && Math.hypot(u-x,v-z) >= .91*this.scale &&
        (!other || Math.hypot(u-other[0],v-other[2]) >= .91*this.scale)
      // Turning the camera alone shouldn't move anyone.
      let spot = from && !travel && open(from[0],from[2]) ? from : beside(paths,foot,angle,this.scale,free,other,from)
      if (from && spot && spot !== from) {
        spot = aroundBend(paths,from,spot,Math.max(.34*this.scale,travel*1.65),open,distance > 2.12*this.scale)
      }
      feet.push(spot)
    }
    return feet
  }
  place(paths, foot, heading, seconds, free) {
    this.feet = this.formation(paths,foot,free)
    this.moving = false
    for (let i = 0; i < this.members.length; i++) {
      const actor = this.members[i], shade = this.shadows[i], spot = this.feet[i]
      const stride = this.strides[i]
      const dt = this.placed && actor.visible ? seconds : 0
      shade.visible = actor.visible = !!spot
      if (!spot) continue
      const [x,y,z] = spot
      // Compare rendered poses, not the quarter-cell samples used for routing.
      const distance = Math.hypot(x-actor.position.x,z-actor.position.z)/actor.scale.x
      stride.advance(distance,dt)
      if (stride.weight) this.moving = true
      const facing = heading + (i === 1 ? .29 : i === 2 ? -.34 : 0)
      actor.rotation.y = stride.weight ? turnToward(actor.rotation.y,facing,dt) : facing
      const hop = i === 1 ? .085*this.scale*Math.abs(stride.lift) : 0
      actor.position.set(x,y+hop,z)
      actor.stride(stride.swing,stride.lift)
      shade.position.set(x,y+.027,z)
    }
    this.placed = true
  }
}