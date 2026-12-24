// The same Cloud Valley artwork is baked into the hand-placed Path world and
// the generated Races islands. Each supplies its own contours and walking floor.
import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three'

const turn = Math.PI * 2

// A small smooth solid used many times in a single batch. Bake the cool bounce
// light into its vertices once, so even the white clouds have lavender bellies.
export function puffGeometry() {
  const geo = new SphereGeometry(1, 12, 8)
  const {position} = geo.attributes
  const colours = []
  const shade = new Color('#b6aeed'), sky = new Color('#d6ecff'), light = new Color('#fffdfd')
  const tint = new Color()
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    if (y < 0) tint.lerpColors(shade, sky, 1 + y)
    else tint.lerpColors(sky, light, Math.min(1, y * 1.5))
    tint.toArray(colours, i * 3)
  }
  geo.setAttribute('color', new Float32BufferAttribute(colours, 3))
  return geo
}

// A continuous, exactly level walking surface with a soft rolled edge. The
// scallops hang DOWN from that edge, not up through the paths and bridge ends.
export function cloudIsland(k, isle, y, coastShape) {
  const {x, z, rx, rz, seed} = isle
  const outline = []
  const count = 48
  for (let i = 0; i < count; i++) {
    const a = i * turn / count, c = Math.cos(a), s = Math.sin(a)
    const radius = coastShape(a, seed)
    const at = (edge, down) => [x + c * (rx * radius + edge), y - down, z + s * (rz * radius + edge)]
    outline.push([at(-.88, 0), at(0, 0), at(.23, .19), at(.22, .62), at(-.42, 1.35)])

    if (i % 2 !== 0) continue
    const wave = .5 + .3 * Math.sin(5 * a + seed) + .2 * Math.cos(9 * a - seed)
    const span = (rx + rz) * .084 + wave * .48
    const h = .56 + .52 * wave
    k.puff(...at(-.08, h - .06), .66 + wave * .47, h, span, i % 6 ? '#fdfeff' : '#ebf6ff', -a)
    if (i % 4 === 0) {
      const roll = .73 + .8 * wave
      k.puff(...at(-.84, Math.max(1.16, roll + .04)), 1.28, roll, span * 1.78, i % 8 ? '#dbcfff' : '#bddbff', -a)
    } else if (wave > .42) {
      k.puff(...at(.72, .5 + wave * .58), .47, .35, .53, '#f4f4ff', -a)
    }
  }
  k.puff(x, y - 1.18, z, rx * .91, 1.08, rz * .91, '#b1b5f4')
  const positions = [], colours = []
  const palette = ['#e2f3ff', '#fafcff', '#fefbff', '#d6eaff', '#a6b2ec', '#9383d6'].map(c => new Color(c))
  function vertex(p, band) {
    positions.push(...p)
    palette[band].toArray(colours, colours.length)
  }
  for (let i = 0; i < count; i++) {
    const a = outline[i], b = outline[(i + 1) % count]
    vertex([x,y,z], 0); vertex(b[0], 1); vertex(a[0], 1)
    for (let j = 0; j < a.length - 1; j++) {
      vertex(a[j], j+1); vertex(b[j], j+1); vertex(b[j+1], j+2)
      vertex(a[j], j+1); vertex(b[j+1], j+2); vertex(a[j+1], j+2)
    }
    vertex([x,y-1.92,z], 5); vertex(a[4], 5); vertex(b[4], 5)
  }
  const cap = new BufferGeometry()
  cap.setAttribute('position', new Float32BufferAttribute(positions, 3))
  cap.setAttribute('color', new Float32BufferAttribute(colours, 3))
  cap.computeVertexNormals()
  k.solid(cap, '#ffffff', new Matrix4())
}

// Warm strips of light sewn into the cloud tops. They still trace the same
// centre lines at both elevations in Path and across every island in Races.
export function sunPath(k, coords, width, y) {
  if (coords.length < 2) return
  const spline = new CatmullRomCurve3(coords.map(([x,z]) => new Vector3(x,y,z)))
  const count = Math.max(2, Math.ceil(spline.getLength() * 3.3))
  let last
  for (let i = 0; i <= count; i++) {
    const centre = spline.getPointAt(i/count), tangent = spline.getTangentAt(i/count)
    const across = new Vector3(-tangent.z, 0, tangent.x).multiplyScalar(width/2)
    const points = [-1.1,-1,1,1.1].map(s => centre.clone().addScaledVector(across,s).toArray())
    if (last) for (let j = 0; j < 3; j++) {
      k.quad(last[j],last[j+1],points[j+1],points[j],j === 1 ? '#ffe2a9' : '#edb375')
    }
    if (i % 2 === 0) {
      const p = centre.clone().addScaledVector(across, .56 * Math.sin(i * 12.9))
      k.rock(p.x,y+.016,p.z,.14,.025,.095,'#fff9de',i)
    }
    last = points
  }
}

// Trunks fork under the cloud line. Tall, wind-swept and blossoming crowns
// keep different silhouettes even when seen at a distance or without colour.
const crowns = [
  ['#779dec', '#9ddaff', '#e7faff'],
  ['#9375db', '#c1abff', '#f0e7ff'],
  ['#6378cf', '#88bcff', '#c9eeff'],
  ['#ac85e2', '#f1bce3', '#fff0fb'],
]

export function cloudTree(k, x, y, z, size, look = 0, broad = false) {
  const [low, mid, high] = crowns[look]
  k.at(x, y, z, .45 * Math.sin(x+z), size, b => {
    b.drum(0,.52,0,.096,.197,1.09,'#785070',8)
    b.beam([0,.81,0],[-.14,1.78,0],.127,'#915971',.074)
    for (const side of [-1,1]) {
      b.beam([0,.77,0],[side*.57,1.36,.09],.089,'#744969',.048)
      b.beam([0,.27,0],[side*.37,.035,.08],.113,'#785070',.057)
    }
    b.drum(0,.75,0,.141,.151,.085,'#ffc75e',8)
    if (broad) {
      b.puff(0,1.63,-.21,1.14,.62,.88,low)
      b.puff(-.64,1.74,.11,.71,.61,.72,mid)
      b.puff(.62,1.89,.02,.73,.75,.79,mid)
      b.puff(-.18,2.25,-.07,.85,.85,.76,high)
      b.puff(.18,1.69,.55,.6,.47,.52,high)
    } else {
      b.puff(0,1.5,-.06,.91,.46,.74,low)
      b.puff(-.45,1.68,.12,.56,.52,.6,mid)
      b.puff(.42,1.83,.02,.58,.58,.64,mid)
      b.puff(-.11,2.13,-.1,.7,.66,.65,mid)
      b.puff(-.22,1.79,.46,.45,.33,.36,high)
      b.puff(.22,1.78,.52,.31,.25,.28,high)
      b.puff(look === 1 ? -.28 : .08,2.44,-.04,.61,look === 2 ? .72 : .56,.55,high)
      b.puff(look === 1 ? .21 : -.39,2.3,.21,.4,.35,.39,high)
    }
    // A little drop of sunlight hanging from the branch.
    b.beam([-.61,1.41,.22],[-.61,.86,.22],.014,'#d7884b')
    b.rock(-.61,.85,.22,.081,.153,.081,'#ffcc64')
  })
}

export function tree(k, x, y, z, size, blossom = false) {
  cloudTree(k,x,y,z,size,blossom ? 3 : 0,true)
}

export function bush(k, x, y, z, r) {
  k.puff(x, y+r*.28, z, r, r*.49, r*.76, '#a9a0ed')
  k.puff(x+r*.48, y+r*.45, z+r*.1, r*.65, r*.59, r*.64, '#b2deff')
  k.puff(x-r*.27, y+r*.62, z-r*.04, r*.68, r*.7, r*.7, '#f7f8ff')
}

export function flowers(k, x, y, z, s = 1, colour = '#ff835a') {
  for (let i = 0; i < 3; i++) {
    const a = x + .17*(i-1)*s, b = z + .11*(i%2)*s, height = (i === 1 ? .36 : .21)*s
    k.beam([a,y,b],[a,y+height,b],.023*s,'#7562ae')
    k.rock(a,y+height,b,.114*s,.105*s,.11*s,i === 2 ? '#fff5d1' : colour,i)
    k.rock(a,y+height+.072*s,b,.052*s,.05*s,.06*s,'#ffcf45')
  }
}