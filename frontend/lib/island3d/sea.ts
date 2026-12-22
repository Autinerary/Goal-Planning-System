/**
 * Sky and sea, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html). Everything, including the little
 * crests in the water, is spatial: no animated noise, remote skybox, texture files, idle orbit or render loop.
 * The prototype's shallows hugged its four hand-placed islands; here the shader is told where every island is.
 */
import * as THREE from 'three'
import { Kit, TAU, dice } from './kit'
import type { World } from '../island/world'

export const MAX_SHALLOWS = 24

const vertexShader = `
  varying vec3 world;
  void main() {
    vec4 p=modelMatrix*vec4(position,1.0);
    world=p.xyz;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`
const sky = `
  varying vec3 world;
  void main(){
    vec3 v=normalize(world-cameraPosition);
    float h=max(v.y,0.);
    vec3 col=mix(vec3(.965,.979,.937), vec3(.4,.812,.985),smoothstep(-.032,.113,h));
    col=mix(col,vec3(.20,.55,.925),smoothstep(.1,.69,h));
    float sun=distance(v,normalize(vec3(-.123,.079,-1.)));
    col=mix(col,vec3(1.,.903,.623),.72*exp(-sun*5.));
    col=mix(col,vec3(1.,.995,.893),1.-smoothstep(.038,.039,sun));
    gl_FragColor=vec4(col,1.);
  }
`
const lagoon = `
  varying vec3 world;
  uniform vec4 isles[${MAX_SHALLOWS}];
  uniform int count;
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1093,.1019,.1217));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
  }
  float beach(vec2 p,vec2 centre,vec2 radius) {
    return (length((p-centre)/radius)-1.)*min(radius.x,radius.y);
  }
  void main() {
    vec2 p=world.xz;
    vec3 v=normalize(world-cameraPosition);
    float reach=length(world-cameraPosition);
    float ripple=noise(p*vec2(.65,3.1));
    float swell=noise(p*.36);
    float shore=1000.;
    for(int i=0;i<${MAX_SHALLOWS};i++) {
      if(i>=count) break;
      shore=min(shore,beach(p,isles[i].xy,isles[i].zw));
    }
    shore+=swell*.92+ripple*.32-.5;
    float deep=smoothstep(0.,13.,shore+2.*swell);
    vec3 col=mix(vec3(.23,.829,.785),vec3(.043,.55,.793),deep);
    col=mix(col,vec3(.035,.37,.663),smoothstep(10.,60.,shore));
    col=mix(col,vec3(.58,.951,.843),.75*(1.-smoothstep(-.6,1.05,shore)));
    float crest=noise(p*vec2(1.64,12.1)+.45*swell);
    float light=max(0.,dot(v,normalize(vec3(-.123,-.102,-1.))));
    float flash=pow(light,42.);
    col+=(.05*(ripple-.5)+.078*(swell-.5))*vec3(.53,1.,1.);
    col=mix(col,vec3(.95,1.,1.),smoothstep(.81-.16*flash,1.,crest)*(.43+.50*flash)*(1.-smoothstep(36.,88.,reach)));
    col=mix(col,vec3(1.,.96,.83),.55*flash*(.4+smoothstep(.4,.78,ripple)));
    col=mix(col,vec3(.61,.846,.909),smoothstep(48.,190.,reach));
    col=mix(col,vec3(.94,.952,.884),smoothstep(138.,338.,reach));
    gl_FragColor=vec4(col,1.);
  }
`

/** The sky, the sea with its shallows round every island, islands in the mist, cloud banks and gulls. */
export function ocean(scene: THREE.Scene, world: World): THREE.Mesh[] {
  const { bounds } = world
  const cx = (bounds.x0 + bounds.x1) / 2
  const cz = (bounds.z0 + bounds.z1) / 2
  const halfDiagonal = Math.hypot(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) / 2

  const dome = new THREE.Mesh(new THREE.SphereGeometry(490 + halfDiagonal, 36, 18), new THREE.ShaderMaterial({
    vertexShader, fragmentShader: sky, side: THREE.BackSide, depthWrite: false,
  }))
  dome.name = 'Daylight'
  dome.renderOrder = -10
  dome.position.set(cx, 0, cz)

  const shallows = world.isles.slice(0, MAX_SHALLOWS).map((i) => new THREE.Vector4(i.x, i.z, i.rx + 0.38, i.rz + 0.45))
  while (shallows.length < MAX_SHALLOWS) shallows.push(new THREE.Vector4(1e4, 1e4, 1, 1))
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(780 + halfDiagonal * 2, 780 + halfDiagonal * 2), new THREE.ShaderMaterial({
    vertexShader, fragmentShader: lagoon,
    uniforms: { isles: { value: shallows }, count: { value: Math.min(world.isles.length, MAX_SHALLOWS) } },
  }))
  sea.rotation.x = -Math.PI / 2
  sea.position.set(cx, 0, cz)
  sea.name = 'Turquoise shallows'
  scene.add(dome, sea)
  scene.fog = new THREE.Fog(0xbfe7f2, 47, 135)

  const far = new Kit()
  const rng = dice(105)
  for (let n = 0; n < 24; n++) {
    const a = (TAU * (n + rng() * 0.8)) / 24
    const d = halfDiagonal + 58 + rng() * 48
    const x = cx + d * Math.sin(a)
    const z = cz + d * Math.cos(a)
    const tall = 1.6 + rng() * 5.8
    far.at(x, 0, z, a, 0.7 + rng() * 0.65, (k) => {
      k.rock(0, -1, 0, 6 + tall, tall, 6, '#6187a2', 0.3, 0.18)
      k.rock(-5, -1, -1, 6, tall * 0.76, 5, '#62909d', 0.6, -0.22)
      k.rock(6, -0.6, -1, 5, tall * 0.48, 4, '#64a397', 0.2, 0.22)
      if (n % 3 !== 0) {
        k.rock(0, tall * 0.41, -0.2, 6, tall * 0.35, 5, '#62aa89', 0.3, 0.15)
        for (const offset of [-4.1, -2.7, -1, 1.7, 3.2]) {
          const size = 1.5 + 1.68 * rng()
          k.drum(offset, tall * 0.53 + size * 0.29, 0, 0, size * 0.35, size, '#397875', 7)
        }
      }
    })
  }
  const mist = far.bake('Islands in the mist', { cast: false, receive: false })
  scene.add(mist)

  const clouds = new Kit()
  for (let i = 0; i < 16; i++) {
    const angle = ((i + rng() * 0.7) * TAU) / 16
    const d = halfDiagonal + 52 + rng() * 20
    clouds.at(cx + d * Math.sin(angle), 6.9 + rng() * 9.5, cz + d * Math.cos(angle), angle, 0.42 + rng() * 0.88, (k) => {
      k.ball(0, 0, 0, 9.7, 0.59, 2.54, '#d7eafa')
      k.ball(-3, 0.61, 0, 3.54, 1.4 + rng(), 2.73, '#fffff4')
      k.ball(0.81, 1.4, 0, 3.97, 1.45 + rng() * 2.71, 2.9, '#fffdf7')
      k.ball(4.6, 0.53, 0, 3.19, 1.43, 2.4, '#fffdfc')
      k.ball(11.7, 0.18, 0.2, 2.42, 0.325, 0.84, '#fff9f2')
    })
  }
  const haze = clouds.bake('Cloud banks', { cast: false, receive: false })
  ;(haze.material as THREE.MeshLambertMaterial).emissive.set('#73899a')
  scene.add(haze)

  // Gulls over each island with steps.
  const birds = new Kit()
  world.isles.forEach((isle, n) => {
    if (n % 2) return
    for (const [dx, y, dz, s] of [[-2.5, 6.5, -isle.rz - 2, 1], [-3.7, 7, -isle.rz - 3, 0.78], [-2.1, 7.55, -isle.rz - 5, 0.63]]) {
      birds.at(isle.x + dx, y, isle.z + dz, -0.52, s, (k) => {
        k.rock(0, 0, 0, 0.1, 0.11, 0.4, '#fff9e0')
        for (const side of [-1, 1]) {
          k.beam([0, 0, 0], [side * 0.47, 0.28, -0.09], 0.093, '#f4f6ef', 0.065)
          k.beam([side * 0.47, 0.28, -0.09], [side * 0.92, 0.14, -0.18], 0.066, '#4b6682', 0.01)
        }
      })
    }
  })
  const gulls = birds.bake('Gulls', { cast: false, receive: false })
  scene.add(gulls)
  return [dome, sea, mist, haze, gulls]
}
