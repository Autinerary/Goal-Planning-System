import {Raycaster, Vector2, MathUtils} from 'three'
import {Cove} from './scene.js'
import {Kit, vec} from './kit.js'
import {grassY, hillY} from './coast.js'
import {team} from './team.js'

// Small enamel field robots. Each carries the same tool as its illustrated portrait.
const navy='#16354b', porcelain='#fff3d3', gold='#ffbe42', aqua='#8dfff4'
const stations = [
  [-1.57,hillY+.03,-3.75,-.45], [-10.97,grassY+.04,2.32,.26],
  [-7.34,grassY+.04,.57,-.34], [2.61,grassY+.15,3.57,-.52],
  [12.06,grassY+.04,1.02,-.3], [10.22,grassY+.04,-1.48,-.84],
]

function robot(i) {
  const {name,paint} = team[i], k = new Kit()
  const [x,y,z,yaw] = stations[i]
  k.drum(0,.035,0,.54,.59,.07,navy,24)
  k.ring(0,.071,0,.51,.032,paint)
  k.ball(0,.6,0,.408,.429,.35,paint)
  k.drum(0,.835,0,.284,.333,.13,navy)
  k.ball(0,1.187,0,.627,.469,.484,porcelain)
  k.ball(0,1.18,.241,.548,.373,.354,navy)
  k.beam([.103,1.49,-.09],[.182,1.874,-.09],.032,navy)
  k.ball(.186,1.836,-.09,.101,.102,.1,paint)
  for(const s of [-1,1]) {
    k.ball(s*.2,.178,.091,.177,.138,.216,navy)
    k.ball(s*.582,1.198,0,.121,.215,.191,paint)
    k.ball(s*.195,1.206,.565,.071,.109,.04,aqua)
    k.beam([s*.35,.734,0],[s*.447,.547,.301],.115,porcelain,.107,10)
    k.ball(s*.441,.533,.333,.137,.123,.135,navy)
  }
  k.beam([-.074,1.053,.569],[.074,1.053,.569],.016,aqua)
  switch(i) {
    case 0: // binoculars
      for(const s of [-1,1]) {
        k.beam([s*.16,.627,.25],[s*.16,.627,.628],.121,navy,.151,12)
        k.beam([s*.16,.627,.631],[s*.16,.627,.655],.098,aqua)
      }
      break
    case 1: // hard hat and plan
      k.ball(0,1.469,0,.595,.289,.472,paint)
      k.ball(0,1.475,.212,.651,.048,.535,gold)
      k.box(0,.573,.38,.68,.357,.082,'#196197',0,.116)
      for(const v of [.5,.602]) k.box(0,v,.436,.48,.026,.018,'#b4f8f2',0,.116)
      break
    case 2: // field guide
      for(const s of [-1,1]) {
        k.box(.196*s,.544,.395,.427,.334,.104,porcelain,s*.4,s*.13)
        k.box(.196*s,.545,.444,.42,.314,.041,'#246951',s*.4,s*.13)
      }
      break
    case 3: // clock face
      k.beam([0,.54,.29],[0,.54,.452],.237,gold,.237,24)
      k.beam([0,.54,.456],[0,.54,.477],.188,porcelain,.188,24)
      k.beam([0,.54,.489],[0,.684,.489],.019,navy)
      k.beam([0,.54,.489],[.116,.48,.489],.019,navy)
      break
    case 4: // magnifier and notebook
      k.ring(.195,1.199,.601,.184,.032,gold,true)
      k.beam([.329,1.06,.604],[.514,.783,.57],.037,gold)
      k.box(0,.543,.379,.49,.365,.074,'#70458b',0,-.136)
      k.box(0,.578,.417,.4,.21,.036,porcelain,0,-.136)
      break
    case 5: // spanner
      k.beam([.34,.238,.472],[.607,.865,.472],.058,'#89bfd2')
      for(const side of [-1,1]) k.beam([.6,.849,.47],[.68+side*.129,1.019-side*.051,.47],.067,'#acd6df')
      for(const v of [.51,.65]) k.box(0,v,.333,.38,.061,.06,gold)
  }
  const mesh=k.bake(name)
  mesh.position.set(x,y,z)
  mesh.rotation.y=yaw
  mesh.userData.bot=i
  return mesh
}

export class CrewCove extends Cove {
  constructor(canvas, gl, ui) {
    super(canvas,gl,ui)
    this.bots=team.map((_,i)=>robot(i))
    this.scene.add(...this.bots)
    this.featured=-1
    this.renderer.shadowMap.needsUpdate=true
  }
  // A robot can be visited directly or from the keyboard-accessible Agents panel.
  tap(x,y) {
    if(this.paused || this.featured>=0) return
    const ray=new Raycaster()
    ray.setFromCamera(new Vector2(2*x/this.w-1,1-2*y/this.h),this.camera)
    const [bot]=ray.intersectObjects(this.bots,false)
    if(bot) {
      const visible=Object.values(this.pieces.variants).flatMap(group=>Object.values(group).filter(mesh=>mesh.visible))
      const [front]=ray.intersectObjects([this.land,...visible],false)
      if(!front || bot.distance<front.distance) return this.ui.meet(bot.object.userData.bot)
    }
    super.tap(x,y)
  }
  moveKey(key,down) {
    if(this.featured<0 || !down) super.moveKey(key,down)
  }
  aim() {
    if(this.featured<0) return super.aim()
    // Frame the actual robot beside (or above) its conversation.
    const bot=this.bots[this.featured], {camera,area}=this
    const angle=bot.rotation.y+this.yaw, pitch=MathUtils.clamp(.19+this.pitch,.08,1.22)
    const centre=bot.position.clone().add(vec(0,.99,0))
    const dist=5.7/Math.sqrt(this.scale), horizontal=dist*Math.cos(pitch)
    const focal=Math.min(area.w*.98,area.h*1.51)*Math.sqrt(this.scale)
    camera.position.set(centre.x+Math.sin(angle)*horizontal,centre.y+Math.sin(pitch)*dist,centre.z+Math.cos(angle)*horizontal)
    camera.lookAt(centre)
    camera.fov=MathUtils.radToDeg(2*Math.atan(this.h/(2*focal)))
    camera.setViewOffset(this.w,this.h,(this.w-area.w)/2-area.x,(this.h-area.h)/2-area.y,this.w,this.h)
    camera.updateMatrixWorld()
  }
}