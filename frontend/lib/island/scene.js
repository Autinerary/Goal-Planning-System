import * as T from 'three'
import {Kit,clamp,vec} from './kit.js'
import {gardenBeds} from './garden.js'
import {coast,grassY,home,hill,plaza,cape,meadow,eastBridge} from './coast.js'
import {landmarks,hare} from './landmarks.js'
import {Footpaths} from './walking.js'
import {TrailParty} from './party.js'

const envelope=[[1.6,0,10.44],[-4.35,9.63,-5.7],[-10,6,.25],[12.4,8.6,-1.85]]
for(const island of [meadow,plaza,cape,hill]) {
  for(let i=0;i<20;i++) {
    const a=i*Math.PI/10
    envelope.push([island.x+(island.rx+1.34)*Math.cos(a),0,island.z+(island.rz+1.32)*Math.sin(a)])
  }
}
const slots=['start','route','question']
const orbitDistance=26
const target=vec(0,2.18,.38)

// Fit the actual three-dimensional silhouette in the unobstructed rectangle.
// Perspective, rather than a scaled bitmap, is maintained even in a phone's
// short landscape view above the open task sheet.
function frameView(r) {
  const aspect=r.w/r.h
  const yaw=-clamp(.21+(1.48-aspect)*.42,.21,.72)
  const pitch=clamp(.384+(1.92-aspect)*.169,.295,.7)
  const sy=Math.sin(yaw), cy=Math.cos(yaw), sp=Math.sin(pitch), cp=Math.cos(pitch)
  const box=new T.Box2()
  for(const [x,y,z] of envelope) {
    const forward=x*sy+(z-target.z)*cy
    const depth=orbitDistance-forward*cp-(y-target.y)*sp
    box.expandByPoint(new T.Vector2((x*cy-(z-target.z)*sy)/depth,(forward*sp-(y-target.y)*cp)/depth))
  }
  const size=box.getSize(new T.Vector2()), mid=box.getCenter(new T.Vector2())
  const focal=Math.min(.963*r.w/size.x,.94*r.h/size.y)
  return {yaw,pitch,focal,cx:r.x+r.w/2-mid.x*focal,cy:r.y+r.h*.528-mid.y*focal}
}

function setSun(scene,renderer) {
  scene.add(new T.HemisphereLight(0xeff7ff,0xc0b5fe,1.5))
  const sun=new T.DirectionalLight(0xfff2e7,1.82)
  sun.position.set(-14,23,13)
  sun.castShadow=true
  const shadow=sun.shadow
  shadow.mapSize.set(2048,2048)
  Object.assign(shadow.camera,{left:-22,right:22,bottom:-19,top:19,near:.35,far:66})
  shadow.camera.updateProjectionMatrix()
  shadow.bias=-.00023
  shadow.normalBias=.026
  shadow.radius=2.6
  const rim=new T.DirectionalLight(0xcadfff,.86)
  rim.position.set(7,6,-14)
  scene.add(sun,rim)
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.enabled=true
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.needsUpdate=true
}

// Low, non-blocking flowers in front of the library, off the route and
// outside the robot stations. Bake once; the normal scene traversal disposes them.
function plantGarden(scene) {
  return gardenBeds(0).map((_,i)=>{
    const k=new Kit()
    k.beam([0,0,0],[0,.41,0],.033,'#528c76')
    k.rock(-.094,.15,0,.14,.057,.06,'#71a870',0,-.45)
    for(let n=0;n<6;n++) {
      const a=n*Math.PI/3
      k.rock(.165*Math.sin(a),.41+.125*Math.cos(a),-.102*Math.cos(a),.119,.105,.098,'#ffffff')
    }
    k.ball(0,.46,.055,.113,.107,.11,'#ffec8e')
    const flower=k.bake(`Garden bed ${i+1}`,{cast:false})
    flower.position.set(-10.52+(i%3)*.67,grassY+.02,4.12-Math.floor(i/3)*.55)
    scene.add(flower)
    return flower
  })
}

export class Cove {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(48,1,.085,540)
  frameId = 0
  visible = false
  motionPreference = matchMedia('(prefers-reduced-motion: reduce)')
  get reduced() {
    return this.motionPreference.matches || !!this.ui.reduceMotion?.()
  }
  keys = new Set()
  yaw = 0
  pitch = 0
  scale = 1
  following = false
  saved = {}
  at = [...home]
  heading = -.21
  constructor(canvas,context,ui) {
    this.canvas=canvas
    this.ui=ui
    this.renderer=new T.WebGLRenderer({canvas,context,antialias:true})
    this.renderer.outputColorSpace=T.SRGBColorSpace
    this.renderer.debug.onShaderError=()=>{throw Error('Could not draw the island on this GPU')}
    setSun(this.scene,this.renderer)
    const {land,obstacles}=coast(this.scene)
    this.land=land
    this.paths=new Footpaths(obstacles)
    this.paths.setCrossing(false)
    this.pieces=landmarks(this.scene)
    this.hero=hare(this.scene)
    this.party=new TrailParty(this.scene,this.hero.body)
    this.spawn()
  }
  spawn() {
    // Stand just left of the court centre so Timekeeper doesn't hide Turtle.
    const x=home[0]-.56, z=home[1]
    this.foot=[x,this.paths.height(x,z),z]
    this.heading=-.21
    this.party.reset()
  }
  resize(w,h,area) {
    if(w<=0 || h<=0 || area.w<=0 || area.h<=0) return
    if(w!==this.w || h!==this.h) {
      this.w=w
      this.h=h
      this.renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1,Math.sqrt(3100000/(w*h))))
      this.renderer.setSize(w,h,false)
    }
    this.area=area
    this.fit=frameView(area)
    this.schedule()
  }
  update({answers,paused,company,hasPlan=true,blooms=0},visible,changes=true) {
    this.visible=visible
    if(!visible || paused) this.stop()
    this.paused=paused
    if(blooms>0 && !this.garden) this.garden=plantGarden(this.scene)
    if(this.garden && this.blooms!==blooms) {
      gardenBeds(blooms).forEach((bed,i)=>{
        const flower=this.garden[i]
        flower.visible=bed.visible
        flower.scale.y=bed.height
        flower.material.color.set(bed.colour)
      })
      this.blooms=blooms
    }
    const wasConnected=!!this.saved.route
    this.paths.setCrossing(!!answers.route)
    if (wasConnected && !answers.route) {
      this.stop()
      this.party.reset()
      if(this.foot[0]>=eastBridge.start) this.spawn()
    }
    for (const slot of slots) {
      const group=this.pieces.variants[slot]
      const choice=answers[slot] || ''
      for(const [id,mesh] of Object.entries(group)) mesh.visible=id===choice
      if (choice!==(this.saved[slot] || '')) {
        this.renderer.shadowMap.needsUpdate=true
        this.finishReveal()
        if (visible && changes && choice && !this.reduced) {
          this.reveal={mesh:group[choice],start:performance.now(),amount:slot==='route'?.14:.46}
        }
      }
    }
    this.saved={...answers}
    this.hero.faces[0].visible=!paused
    this.hero.faces[1].visible=paused
    this.hero.folded.visible=hasPlan
    if(company!==this.pieces.buddy.visible) {
      this.stop()
      this.party.reset()
      this.pieces.buddy.visible=company
      this.renderer.shadowMap.needsUpdate=true
      if(company) {
        this.beforeCompany={foot:this.foot,heading:this.heading,following:this.following}
        // Two rows on the narrow lookout, with the fox and Turtle in front.
        this.foot=[2.12,this.paths.height(2.12,7.42),7.42]
        this.heading=-.12
        this.setFollow(true)
        this.pitch=.39
        this.yaw=-(this.fit?.yaw ?? -.21)
        this.scale=.86
      } else {
        const old=this.beforeCompany
        this.setFollow(old?.following || false)
        if(old && (old.foot[0]<eastBridge.start || answers.route)) {
          this.foot=old.foot
          this.heading=old.heading
        } else this.spawn()
      }
    }
    this.schedule()
  }
  finishReveal() {
    if(!this.reveal) return
    this.reveal.mesh.scale.y=1
    this.renderer.shadowMap.needsUpdate=true
    this.reveal=null
  }
  stop() {
    this.keys.clear()
    this.journey=null
    this.finishReveal()
    this.lastTime=0
    this.schedule()
  }
  setFollow(enabled) {
    this.following=enabled
    this.scale=1
    this.yaw=0
    this.pitch=0
    this.ui.onFollow(enabled)
    this.schedule()
  }
  reset() {
    this.stop()
    this.spawn()
    this.setFollow(false)
  }
  turn(dx,dy) {
    this.yaw-=dx
    this.pitch=clamp(this.pitch+dy,-.53,.93)
    this.schedule()
  }
  zoom(factor) {
    this.scale=clamp(this.scale*factor,.71,this.following?1.74:2.65)
    this.schedule()
  }
  aim() {
    const {camera,fit,area}=this
    const yaw=fit.yaw+this.yaw, orbit=!this.following
    this.bearing=yaw
    let pitch=clamp((orbit ? fit.pitch : .342)+this.pitch,.14,1.29)
    // Zoom in with the lens rather than moving the camera through the party.
    const distance=orbit?orbitDistance/Math.sqrt(this.scale):7.16/Math.min(1,this.scale)
    const centre=orbit?target:vec(this.foot[0],this.foot[1]+1.08,this.foot[2])
    // When the camera would be inside a roof in Walk, lift it above the roof.
    if(!orbit) {
      for(const [x,z,r] of this.paths.obstacles) {
        const dx=x-centre.x,dz=z-centre.z, along=dx*Math.sin(yaw)+dz*Math.cos(yaw)
        if(along<.55 || along>distance || Math.abs(dx*Math.cos(yaw)-dz*Math.sin(yaw))>r+.23) continue
        const top=r>1.4?7.1:2.45
        pitch=Math.max(pitch,Math.min(1.22,Math.atan2(top,along)))
      }
    }
    const side=distance*Math.cos(pitch)
    camera.position.set(centre.x+Math.sin(yaw)*side,centre.y+Math.sin(pitch)*distance,centre.z+Math.cos(yaw)*side)
    camera.lookAt(centre)
    camera.updateMatrixWorld()
    const {focal,cx,cy}=orbit?fit:this.party.walkView(camera,area,this.scale)
    const zoom=orbit?Math.sqrt(this.scale):1
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(this.h/(2*focal*zoom)))
    camera.setViewOffset(this.w,this.h,this.w/2-cx,this.h/2-cy,this.w,this.h)
  }
  pins() {
    const anchors=[[-9.76,this.saved.start?5.9:5.17,-.2],[7.1,this.saved.route?3.55:2.43,-.5],[12.37,this.saved.question?8.79:4.6,-1.85]]
    return anchors.map(at=>{
      const p=vec(...at).project(this.camera)
      return {x:(p.x+1)*this.w/2,y:(1-p.y)*this.h/2,behind:p.z< -1 || p.z>1}
    })
  }
  tap(x,y) {
    if(this.paused) return
    const ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(x*2/this.w-1,1-y*2/this.h),this.camera)
    const targets=slots.map(key=>this.pieces.variants[key][this.saved[key] || ''])
    const [hit]=ray.intersectObjects([this.land,...targets],false)
    if(!hit) return
    const stop=hit.object.userData.stop
    if(stop!==undefined && !(stop===1 && this.saved.route)) {
      this.ui.onVisit(stop)
      return
    }
    this.walkTo(hit.point.x,hit.point.z)
  }
  walkTo(x,z) {
    if(this.paused) return
    this.keys.clear()
    if(x>=eastBridge.end-.98 && !this.saved.route) {
      this.ui.onHelp('Save your route to walk across. You can still open stop 3.')
      return
    }
    const path=this.paths.route(this.foot,x,z)
    if(!path || path.length<2) return
    const end=path[path.length-1]
    this.ui.onHelp('')
    if(this.reduced) {
      this.foot=end
      this.party.reset()
      this.journey=null
    } else {
      this.journey={path,index:0,start:performance.now(),duration:clamp(path.length*60,220,3500)}
    }
    this.schedule()
  }
  step(side,forward,distance) {
    const yaw=this.bearing
    const amount=distance/Math.max(1,Math.hypot(side,forward))
    const dx=(Math.cos(yaw)*side-Math.sin(yaw)*forward)*amount
    const dz=(-Math.sin(yaw)*side-Math.cos(yaw)*forward)*amount
    const before=this.foot
    this.foot=this.paths.move(before,dx,dz)
    this.heading=Math.atan2(dx,dz)
  }
  moveKey(key,down) {
    if(!down) { this.keys.delete(key); return }
    if(this.paused || this.keys.has(key)) return
    this.journey=null
    this.keys.add(key)
    this.advance(.058)
    this.lastTime=performance.now()
    this.schedule()
  }
  advance(seconds) {
    const side=Number(this.keys.has('d'))-Number(this.keys.has('a'))
    const forward=Number(this.keys.has('w'))-Number(this.keys.has('s'))
    if(side || forward) this.step(side,forward,seconds*3.87)
  }
  tick(now) {
    const delta=this.lastTime ? clamp((now-this.lastTime)*.001,0,.046) : 0
    this.lastTime=now
    const free=(x,z)=>{
      const {buddy}=this.pieces
      return !(buddy.visible && Math.hypot(buddy.position.x-x,buddy.position.z-z)<.9) &&
        !this.bots?.some(bot=>Math.hypot(bot.position.x-x,bot.position.z-z)<1.03)
    }
    if(this.journey) {
      const step=this.party.walk(this.paths,this.journey,now,this.reduced,free)
      this.foot=step.foot
      this.heading=step.heading
      if(step.done) this.journey=null
    } else if(this.keys.size) this.advance(delta)
    this.party.place(this.paths,this.foot,this.heading,this.paused || this.reduced ? 0 : delta,free)
    if(this.reveal) {
      const t=clamp((now-this.reveal.start)/430,0,1)
      this.reveal.mesh.scale.y=1-this.reveal.amount*(1-t)**3
      if(t===1 || this.reduced) this.finishReveal()
    }
  }
  draw(now) {
    if(!this.visible || !this.fit) return
    this.tick(now)
    this.aim(now)
    this.renderer.render(this.scene,this.camera)
    this.ui.onPins(this.pins())
    if(this.keys.size || this.journey || this.party.moving || this.reveal) this.schedule()
  }
  schedule() {
    if(this.frameId || !this.visible) return
    this.frameId=requestAnimationFrame(now=>{
      this.frameId=0
      try { this.draw(now) } catch(error) { this.ui.onError(error) }
    })
  }
  dispose() {
    this.visible=false
    cancelAnimationFrame(this.frameId)
    this.scene.traverse(piece=>{
      piece.geometry?.dispose()
      piece.material?.dispose()
      piece.shadow?.dispose()
    })
    this.renderer.dispose()
  }
}