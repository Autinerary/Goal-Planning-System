// Real joints, transforms and ray picks, without a browser or a WebGL context.
import assert from 'node:assert/strict'
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import { hare } from './landmarks.js'
import { TrailParty } from './party.js'
import { robot } from './robot.js'
import { team } from './team.js'
import { BotVisit } from './visit.js'

const floor = {height: () => 1}
const clear = () => true
const dt = 1/60
const opposite = (a,b) => a*b < 0
const legs = (actor, part) => ['left','right'].map(side => actor.getObjectByName(`${part} · ${side}`))
const speech = () => ({offsetWidth:70,offsetHeight:42,style:{setProperty(key,value){this[key]=value}},
  toggleAttribute(key,value){this[key]=value}})

for (const scale of [1,.75]) {
  const scene = new Scene()
  const party = new TrailParty(scene,hare(scene).body,scale)
  const {traveller,turtle} = party
  const boots = legs(traveller,'Boot'), front = legs(turtle,'Front foot'), back = legs(turtle,'Back foot')
  const paws = legs(party.hare,'Paw'), ears = party.hare.getObjectByName('Hare · ears')
  const arm = traveller.getObjectByName('Left sleeve')
  const move = (i,seconds=dt) => party.place(floor,[0,1,i*.06*scale],0,seconds,clear)
  move(0)
  const heel = boots[0].position.z
  const steps = new Set()
  let hopped = false, trotted = false
  for (let i=1; i<=48; i++) {
    move(i)
    const [a,b] = boots.map(leg => leg.position.z-heel)
    if (Math.abs(a)>.05) {
      steps.add(Math.sign(a))
      assert.ok(opposite(a,b) && opposite(a,-Math.sin(arm.rotation.x)), 'sleeves counter the boots')
    }
    // At least one rolling sole is in contact throughout the stride.
    const soles = boots.map(m => m.position.y - Math.hypot(.155*Math.cos(m.rotation.x),.248*Math.sin(m.rotation.x)))
    assert.ok(Math.abs(Math.min(...soles)-.005) < 1e-6)
    if (party.hare.position.y>1.02 && ears.rotation.x<-.1 && opposite(...paws.map(m=>m.rotation.x))) hopped = true
    if (opposite(...front.map(m=>m.rotation.x)) && opposite(front[0].rotation.x,back[0].rotation.x)) trotted = true
  }
  assert.equal(steps.size,2)
  assert.ok(hopped && trotted)
  for (let i=0; i<10; i++) move(48)
  assert.ok(!party.moving && !arm.rotation.x && !ears.rotation.x, 'no marching in place')
  move(49)
  assert.ok(party.moving)
  move(60,0)
  assert.ok(!party.moving && party.hare.position.y===1, 'Calm or a reset settles immediately')
  for (const leg of [...boots,...paws,...front,...back]) assert.ok(leg.rotation.x===0)
}

for (const [i,member] of team.entries()) {
  const bot = robot(i)
  const hand = bot.getObjectByName('Waving hand'), eyes = bot.getObjectByName('Eyes')
  const grip = () => hand.localToWorld(new Vector3(0,-.3,0))
  const rest = grip()
  bot.pose(.28)
  assert.ok(eyes.scale.y<.1)
  bot.pose(.5)
  const high = grip()
  bot.pose(.74)
  assert.ok(high.y>rest.y+.48 && high.distanceTo(grip())>.2, `${member.name} raises and waves a hand`)
  bot.updateMatrixWorld()
  for (const point of [grip(), new Vector3(0,1.19,0)]) {
    const ray = new Raycaster(new Vector3(point.x,point.y,5),new Vector3(0,0,-1))
    const [hit] = ray.intersectObject(bot,true)
    assert.equal(hit?.object.userData.bot,i, 'both hand and helmet select the right agent')
  }
  bot.gait.advance(.26,.1)
  bot.pose()
  assert.ok(!bot.getObjectByName('Station').visible && opposite(...legs(bot,'Boot').map(m=>m.rotation.x)))
  bot.gait.advance(0,0)
  bot.pose()
  assert.ok(grip().equals(rest) && eyes.scale.y===1 && bot.getObjectByName('Station').visible)
}

// The first frame is the previous camera, not a cut. Include the complete
// outstretched hand beside chat and above it, including 200% text on a phone.
for (const [area,width,height] of [
  [{x:410,y:92,w:402,h:520},70,42], [{x:8,y:66,w:350,h:163},70,42],
  [{x:8,y:84,w:594,h:177},115,64], [{x:0,y:0,w:320,h:101},115,54],
]) {
  const w=area.x+area.w+8, h=790
  const camera=new PerspectiveCamera(48,w/h,.085,540)
  camera.position.set(4,11,18)
  camera.lookAt(0,2,0)
  camera.setViewOffset(w,h,-21,15,w,h)
  const label=speech()
  label.offsetWidth=width
  Object.defineProperty(label,'offsetHeight',{get:()=>label.hidden?0:height})
  const visit=new BotVisit(label), bot=robot(1), other=robot(4)
  const scene=new Scene(), party=new TrailParty(scene,hare(scene).body,.75)
  const view={camera,area,w,h,scale:1,yaw:0,pitch:0,reduced:false,party,bots:[bot,other],renderer:{shadowMap:{}}}
  bot.position.set(-4,1,3)
  other.position.set(7,2,1)
  other.rotation.y=-2.4
  other.scale.setScalar(.8)
  const eye=camera.position.clone(), lens=camera.projectionMatrix.clone()
  const hand=bot.getObjectByName('Waving hand')
  visit.focus(bot,view,.42)
  visit.near=4*bot.scale.x
  assert.ok(visit.draw(view,100) && camera.position.distanceTo(eye)<1e-8)
  lens.elements.forEach((v,i)=>assert.ok(Math.abs(v-camera.projectionMatrix.elements[i])<1e-8))
  visit.draw(view,440)
  const halfway=camera.position.clone()
  visit.focus(bot,view,.42)
  assert.equal(visit.start,100,'a redraw must not restart the greeting')
  const p=new Vector3()
  for(let now=790; now<1970; now+=123) {
    assert.ok(visit.draw(view,now) && !label.hidden && visit.bubble)
    assert.ok(visit.bubble.y>=area.y && visit.bubble.y+visit.bubble.h<=area.y+area.h)
    assert.ok(visit.bubble.x>=area.x && visit.bubble.x+visit.bubble.w<=area.x+area.w)
    assert.equal(label['data-beside'],area.h===101)
    bot.updateMatrixWorld()
    bot.traverseVisible(m=>{
      if(!m.isMesh) return
      const positions=m.geometry.attributes.position
      for(let i=0;i<positions.count;i++) {
        p.fromBufferAttribute(positions,i).applyMatrix4(m.matrixWorld).project(camera)
        const x=(1+p.x)*w/2-area.x, y=(1-p.y)*h/2-area.y
        assert.ok(x>0 && x<area.w && y>0 && y<area.h && Math.abs(p.z)<1,`${m.name} cropped during wave`)
        if (label['data-beside']) assert.ok(x+area.x<visit.bubble.x,'side greeting clear of the robot')
      }
    })
  }
  assert.ok(eye.distanceTo(halfway)>1 && camera.position.distanceTo(halfway)>1)
  for(const actor of [...party.members,...party.shadows,other]) actor.traverse(part=>{
    assert.ok(!camera.layers.test(part.layers),'nearby actors cannot cover the face or waving hand')
  })
  assert.ok(camera.layers.test(hand.layers) && party.traveller.visible)
  const portrait=camera.projectionMatrix.clone()
  assert.ok(!visit.draw(view,3100) && label.hidden && hand.rotation.z===0, 'finite wave')
  assert.ok(!visit.draw(view,3120) && label.hidden && camera.projectionMatrix.equals(portrait), 'fading text does not move the camera')
  visit.wave(bot)
  visit.draw(view,3150)
  visit.draw(view,3640)
  assert.ok(hand.rotation.z!==0 && !label.hidden)
  visit.focus(other,view,.7)
  visit.near=4*other.scale.x
  assert.ok(label.hidden && hand.rotation.z===0, 'switching resets the previous bot')
  assert.ok(visit.draw(view,3700))
  view.reduced=true
  assert.ok(!visit.draw(view,3800) && !label.hidden && !visit.from, 'Calm skips the approach and retains Hi')
  assert.ok(other.getObjectByName('Waving hand').rotation.z===0)
  assert.ok(camera.layers.test(other.layers) && !camera.layers.test(hand.layers))
  visit.clear()
  assert.ok(!visit.bot && label.hidden && camera.near===.085)
  for(const actor of [...party.members,...party.shadows,bot,other]) actor.traverse(part=>{
    assert.ok(camera.layers.test(part.layers),'closing restores every actor to the camera and picking layer')
  })
  view.reduced=false
  const end=camera.position.clone()
  visit.wave(other)
  visit.draw(view,4000)
  assert.ok(visit.draw(view,4650) && !label.hidden && camera.position.equals(end), 'a zoom wave does not take over the camera')
  if (area.h===101) {
    assert.ok(label['data-beside'] && !label['data-left'])
    camera.setViewOffset(w,h,w/2-240,camera.view.offsetY,w,h)
    visit.draw(view,4700)
    assert.ok(!label.hidden && label['data-left'] && visit.bubble.x>=area.x,'the other edge has room for Hi')
  }
  assert.ok(!visit.draw(view,6600) && label.hidden && !visit.bot)
}

// Zoom-only: the robot remains where it was. The speech tail follows it
// even when the text has to move in from the edge or below the work row.
{
  const w=336, h=270, camera=new PerspectiveCamera(48,w/h,.085,540)
  camera.position.set(0,0,16)
  camera.updateMatrixWorld()
  const bot=robot(1), label=speech(), visit=new BotVisit(label)
  const area={x:w/2-22,y:0,w:150,h}, view={camera,area,w,h}
  visit.wave(bot)
  visit.draw(view,0)
  visit.draw(view,550)
  assert.ok(!label.hidden && visit.bubble.x>=area.x && !label['data-below'])
  assert.equal(parseFloat(label.style.left)+parseFloat(label.style['--tip-shift']),w/2)
  area.y=85
  area.h=h-area.y
  visit.draw(view,700)
  assert.ok(!label.hidden && label['data-below'] && visit.bubble.y>=h/2)
  assert.ok(visit.bubble.y+visit.bubble.h<=h && camera.position.equals(new Vector3(0,0,16)))
}
console.log('Cloud Valley: footfalls, six waves, picking, smooth close-ups, mobile framing and Calm passed')