// No floor at the horizon: looking down between the bridges reveals a second,
// much lower layer of clouds. All light and weather are static, even in Walk.
import * as T from 'three'
import {Kit, dice, TAU} from './kit.js'

const vertexShader = `
  varying vec3 ray;
  void main() {
    ray = position;
    vec4 clip = projectionMatrix * viewMatrix * vec4(position, 0.0);
    gl_Position = clip.xyww;
  }
`
const fragmentShader = `
  varying vec3 ray;
  void main() {
    vec3 v = normalize(ray);
    vec3 sky = mix(vec3(.57,.53,.88), vec3(.4,.71,1.), smoothstep(-1.,-.36,v.y));
    sky = mix(sky, vec3(.76,.86,1.), smoothstep(-.45,-.055,v.y));
    sky = mix(sky, vec3(.99,.95,.99), smoothstep(-.065,.027,v.y));
    sky = mix(sky, vec3(.47,.82,1.), smoothstep(.015,.19,v.y));
    sky = mix(sky, vec3(.24,.45,.92), smoothstep(.17,.74,v.y));
    float sun = distance(v, normalize(vec3(-.09,-.008,-1.)));
    sky = mix(sky, vec3(1.,.83,.64), .55*exp(-sun*6.));
    sky = mix(sky, vec3(1.,.995,.89), 1.-smoothstep(.03,.032,sun));
    sky = mix(sky, vec3(1.,1.,.95), .72*(1.-smoothstep(.0004,.0014,abs(sun-.04))));
    gl_FragColor = vec4(sky, 1.);
  }
`

function bank(k, x, y, z, angle, size, rng) {
  k.at(x,y,z,angle,size,b => {
    b.puff(0,-.54,0,9.6,1.16,3.9,'#cad9ff')
    b.puff(-5.6,.15,.3,3.92,1.76,3.1,'#e2ecff')
    b.puff(-1.3,1,0,4.61,2.3 + rng()*2.1,3.47,'#fefeff')
    b.puff(3.02,.72,0,3.18,1.55 + rng()*1.74,2.91,'#f9f7ff')
    b.puff(6.13,-.2,.54,3.28,1.35,2.36,'#dce9ff')
    b.puff(10.6,-.44,.51,2.03,.39,1.23,'#f3efff')
  })
}

// Twelve stitched gores meet a little brass basket. They stay well beyond the
// last island, so a balloon can never come between the camera and a robot.
function balloon(k, x, y, z, size, colour) {
  k.at(x,y,z,.3,size,b => {
    const profile = [[.31,1.16],[.69,1.83],[1.18,2.61],[1.32,3.21],[1.18,3.87],[.76,4.39],[.1,4.61]]
    const point = (j,i) => [profile[j][0]*Math.cos(TAU*i/24),profile[j][1],profile[j][0]*Math.sin(TAU*i/24)]
    for (let i = 0; i < 24; i++) {
      for (let j = 1; j < profile.length; j++) {
        b.quad(point(j-1,i),point(j,i),point(j,i+1),point(j-1,i+1),i % 4 < 2 ? colour : '#fff8da')
      }
      if (i % 6 === 0) b.beam(point(0,i),[.28*Math.cos(TAU*i/24),.29,.28*Math.sin(TAU*i/24)],.028,'#6c4774')
    }
    b.drum(0,.13,0,.38,.28,.42,'#995738',8)
    b.drum(0,.34,0,.4,.4,.095,'#ffa94b',8)
    b.drum(0,1.12,0,.36,.36,.16,'#f4a451',12)
    b.ball(0,4.58,0,.21,.11,.21,'#ffbf58')
  })
}

export function cloudSky(scene, {x0,x1,z0,z1}, isles) {
  // A direction-only skydome stays centred even on a plan hundreds of units
  // long. Real foreground clouds still change perspective when you walk.
  const sky = new T.Mesh(new T.SphereGeometry(1,32,16),new T.ShaderMaterial({
    vertexShader, fragmentShader, side:T.BackSide, depthWrite:false,
  }))
  sky.frustumCulled = false
  sky.renderOrder = -10
  sky.name = 'Cloud Valley · sky'
  scene.add(sky)
  scene.fog = new T.Fog(0xe2eaff,38,118)
  const rng = dice(105), clouds = new Kit(), flight = new Kit()
  for (const side of [-1,1]) {
    const edge = side < 0 ? z0 : z1
    for (let x = x0-55; x < x1+65; x += 20) {
      bank(clouds,x,1+rng()*9,edge+side*(41+rng()*18),rng()-.5,.83+rng()*.84,rng)
      bank(clouds,x+3,-5-rng()*6,edge+side*(15+rng()*9),rng()-.5,.67+rng()*.57,rng)
    }
    for (let z = z0-28; z <= z1+32; z += 18) {
      bank(clouds,(side < 0 ? x0 : x1)+side*48,1+rng()*8,z,Math.PI/2,1.1+rng()*.65,rng)
    }
  }
  for (const {x,z,rx,rz} of isles) {
    for (const side of [-1,1]) {
      bank(clouds,x+side*rx,-10-rng()*6,z+side*(rz+3+rng()*4),rng()-.5,.43+rng()*.6,rng)
    }
  }
  // The low banks and distant balloons aren't part of the raycast or shadow map.
  const haze = clouds.bake('Drifts above and below the trail',{cast:false,receive:false})
  haze.material.emissive.set('#7472a4')
  scene.add(haze)
  for (let x = x0; x <= x1; x += 45) {
    balloon(flight,x-3,4.7,z0-22,1.04,'#8071e3')
    balloon(flight,x+32,1.3,z0-28,.83,'#f99874')
    balloon(flight,x+7,5.1,z1+26,.94,'#478de9')
  }
  scene.add(flight.bake('Travellers in the distance',{cast:false,receive:false}))
}