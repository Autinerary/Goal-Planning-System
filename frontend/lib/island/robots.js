import {Raycaster, Vector2} from 'three'
import {Cove} from './scene.js'
import {grassY, hillY} from './coast.js'
import {robot} from './robot.js'
import {BotVisit} from './visit.js'

// Position, resting yaw, then the turn and optional higher view that keep
// the waving hand clear of the cotton trees and the east bridge railing.
const stations = [
  [-1.57,hillY+.03,-3.75,-.45,.34], [-10.97,grassY+.04,2.32,.26,.39],
  [-7.34,grassY+.04,.57,-.34,.48,.385], [2.61,grassY+.15,3.57,-.52,-.28],
  [12.06,grassY+.04,1.02,-.3,.34], [10.22,grassY+.04,-1.48,-.84,1.28,.385],
]

export class CrewCove extends Cove {
  constructor(canvas, gl, ui) {
    super(canvas,gl,ui)
    this.bots=stations.map(([x,y,z,yaw],i)=>{
      const bot=robot(i)
      bot.position.set(x,y,z)
      bot.rotation.y=yaw
      return bot
    })
    this.scene.add(...this.bots)
    this.featured=-1
    this.visit=new BotVisit(ui.hello)
    this.renderer.shadowMap.needsUpdate=true
  }
  feature(index) {
    if(index===this.featured) return
    this.stop()
    this.setFollow(false)
    this.featured=index
    const bot=this.bots[index]
    if(bot) this.visit.focus(bot,this,bot.rotation.y+stations[index][4],stations[index][5])
    else this.visit.clear()
  }
  botAt(x,y) {
    const ray=new Raycaster()
    ray.setFromCamera(new Vector2(2*x/this.w-1,1-2*y/this.h),this.camera)
    const [bot]=ray.intersectObjects(this.bots,true)
    if(bot) {
      const visible=Object.values(this.pieces.variants).flatMap(group=>Object.values(group).filter(mesh=>mesh.visible))
      const [front]=ray.intersectObjects([this.land,...visible],false)
      if(!front || bot.distance<front.distance) return this.bots[bot.object.userData.bot]
    }
  }
  // A robot can be visited directly or from the keyboard-accessible Agents panel.
  tap(x,y) {
    if(this.paused) return
    const bot=this.botAt(x,y)
    if(bot && this.bots[this.featured]!==bot) return this.ui.meet(bot.userData.bot)
    if(this.featured>=0) {
      if(bot) { this.visit.wave(bot); this.schedule() }
      return
    }
    super.tap(x,y)
  }
  zoom(factor,x,y) {
    if(factor>1 && !this.paused && !this.visit.playing) {
      this.visit.wave(this.bots[this.featured] || (x!==undefined && this.botAt(x,y)))
    }
    super.zoom(factor)
  }
  moveKey(key,down) {
    if(this.featured<0 || !down) super.moveKey(key,down)
  }
  aim(now) {
    if(this.featured<0) super.aim()
    if(this.visit.draw(this,now)) this.schedule()
  }
  dispose() {
    this.visit.clear()
    super.dispose()
  }
}