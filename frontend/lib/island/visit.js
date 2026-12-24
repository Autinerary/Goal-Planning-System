// One response per encounter, shared by the 3D scenes. Zooming over a robot
// gets a wave, but only an explicit visit opens a conversation.
import { MathUtils, Vector3 } from 'three'

const {clamp, lerp, smoothstep, degToRad, radToDeg} = MathUtils
const distance = 5.5

export class BotVisit {
  centre = new Vector3()
  anchor = new Vector3()
  constructor(label) {
    this.label = label
    this.clear()
  }

  clear() {
    this.restore?.()
    this.restore = null
    this.portrait = null
    this.bot?.pose()
    this.bot = null
    this.from = null
    this.bubble = null
    this.beside = false
    this.focused = false
    this.playing = false
    if (this.label) this.label.hidden = true
    clearTimeout(this.hide)
  }

  // Don't restart the wave for every wheel event or re-render of the chat.
  wave(bot) {
    if (!bot || (this.bot === bot && this.playing)) return
    if (bot !== this.bot) this.clear()
    clearTimeout(this.hide)
    this.bot = bot
    this.facing = bot.rotation.y
    this.turning = !this.focused
    this.playing = true
    this.start = null
    this.delay = 0
  }

  focus(bot, view, angle, elevation=.19, scenery=[]) {
    if (this.focused && bot === this.bot) return
    const {camera, yaw, pitch, scale} = view
    const near = camera.near
    const last = this.focused && this.bot
    this.clear()
    if (!bot) return
    this.wave(bot)
    this.focused = true
    this.angle = angle
    this.elevation = elevation
    this.orbit = {yaw,pitch,scale}
    // A companion can stand directly in front of the speaker. In a close-up
    // only, leave the other actors out of the camera and picking layer. Their
    // visibility, walking routes, work assignments and positions never change.
    const normalNear = camera.near, excluded = []
    this.portrait = () => {
      const omit = part => {
        if (!part.layers.isEnabled(0)) return
        part.layers.disable(0)
        excluded.push(part.layers)
      }
      for (const actor of [...view.party.members,...view.party.shadows,...view.bots,...scenery]) {
        if (actor !== bot) actor.traverse(omit)
      }
      view.renderer.shadowMap.needsUpdate = true
    }
    this.restore = () => {
      camera.near = normalNear
      for (const layers of excluded) layers.enable(0)
      if (excluded.length) view.renderer.shadowMap.needsUpdate = true
    }
    this.near = normalNear
    const v = camera.view
    if (!v?.enabled) return
    // Start at the actual previous view, including a manually rotated Walk
    // or a half-finished visit to a different robot. Offsets use CSS pixels.
    const depth = last ? distance*last.scale.x : Math.max(4,camera.position.distanceTo(bot.position))
    this.from = {
      near, eye:camera.position.clone(), target:camera.getWorldDirection(new Vector3()).multiplyScalar(depth).add(camera.position),
      focal:.5/Math.tan(degToRad(camera.fov)/2), x:.5-v.offsetX/v.fullWidth, y:.5-v.offsetY/v.fullHeight,
    }
    this.delay = .33
  }

  aim({camera,area,w,h,yaw,pitch,scale}, elapsed) {
    const size = this.bot.scale.x, centre = this.centre.copy(this.bot.position)
    centre.y += .97*size
    const angle = this.angle+yaw-this.orbit.yaw, tilt = clamp(this.elevation+pitch-this.orbit.pitch,.08,1.22)
    const radius = distance*size, side = radius*Math.cos(tilt)
    const eye = camera.position.set(Math.sin(angle)*side,Math.sin(tilt)*radius,Math.cos(angle)*side).add(centre)
    // Measure at the user's text size, including the tail and a little air.
    // Keep this space even after the bubble fades so the lens doesn't jump.
    if (this.label) this.label.hidden = false
    const text = (this.label?.offsetHeight || 0) + 13
    // At 200% text a short pane can leave only a few pixels for the actor.
    // Spend spare width instead, on the side opposite the waving hand.
    const width = this.label?.offsetWidth || 0
    this.beside = width>0 && area.h-text<80 && area.w-width>=140
    const space = this.beside ? 0 : Math.min(area.h*.7,Math.max(text,Math.min(60,area.h*.36)))
    const room = this.beside ? area.w-width-16 : area.w
    const zoom = clamp(scale/this.orbit.scale,.65,1.23)
    const fit = lerp(2.04,1.72,smoothstep(area.h,220,420))
    let focal = Math.min(room*1.68,(area.h-space)*fit)*zoom
    let x = area.x+room/2, y = area.y+(area.h+space)/2
    camera.near = this.near
    if (this.from) {
      const t = smoothstep(elapsed,0,.68), a = this.from
      const arch = Math.min(5,eye.distanceTo(a.eye)*.25)
      eye.lerp(a.eye,1-t)
      eye.y += arch*4*t*(1-t)
      camera.near = lerp(a.near,this.near,t)
      centre.lerp(a.target,1-t)
      focal = lerp(a.focal*h,focal,t)
      x = lerp(a.x*w,x,t)
      y = lerp(a.y*h,y,t)
      if (t===1) this.from = null
    }
    if (this.portrait && elapsed>=.44) {
      this.portrait()
      this.portrait = null
    }
    camera.lookAt(centre)
    camera.fov = radToDeg(2*Math.atan(h/(2*focal)))
    camera.setViewOffset(w,h,w/2-x,h/2-y,w,h)
    camera.updateMatrixWorld()
  }

  positionLabel({camera,area,w,h}, amount) {
    this.bubble = null
    const el = this.label
    if (!el) return
    if (amount<=0) { el.hidden = true; return }
    el.hidden = false
    const half = el.offsetWidth/2, height = el.offsetHeight, size = this.bot.scale.x
    const p = this.anchor.copy(this.bot.position)
    // A pinch can bring an edge station right against the bezel or crew bar.
    // Try above, then below, then beside the face without moving the camera.
    let side = this.beside, below = false, offset = 0
    if (!side) {
      p.y += 2.08*size
      p.project(camera)
      if (!this.focused && (1-p.y)*h/2-9-height<area.y) {
        p.copy(this.bot.position).project(camera)
        below = (1-p.y)*h/2+9+height<=area.y+area.h
        side = !below
      }
    }
    if (side) {
      p.copy(this.bot.position)
      p.y += 1.2*size
      p.applyMatrix4(camera.matrixWorldInverse)
      // Leave one outstretched arm of clearance at this depth in CSS pixels.
      offset = half+14+1.1*size*w*camera.projectionMatrix.elements[0]/(-2*p.z)
      p.applyMatrix4(camera.projectionMatrix)
    }
    const tip = (1+p.x)*w/2
    const min = area.x+half+2, max = area.x+area.w-half-2
    const left = side && tip+offset>max
    const x = side ? tip+(left ? -offset : offset) : clamp(tip,min,max)
    const y = (1-p.y)*h/2+(side ? height/2 : below ? height+9 : -9)
    el.hidden = Math.abs(p.z)>1 || tip<area.x || tip>area.x+area.w || x<min || x>max || y-height<area.y || y>area.y+area.h
    if (el.hidden) return
    this.bubble = side ? {x:x-half-(left?0:9),y:y-height,w:half*2+9,h:height}
      : {x:x-half,y:y-height-(below?9:0),w:half*2,h:height+9}
    el.toggleAttribute('data-beside',side)
    el.toggleAttribute('data-left',left)
    el.toggleAttribute('data-below',below)
    el.style.setProperty('--tip-shift',`${tip-x}px`)
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    el.style.opacity = String(amount)
    el.style.transform = `translate(-50%,-100%) scale(${.78+.22*amount})`
  }

  // Return whether this encounter needs another frame. A still close-up
  // and a Calm greeting cost no idle frames, even with the chat left open.
  draw(view, now) {
    const bot = this.bot
    if (!bot) return false
    const calm = view.reduced || view.paused
    this.start ??= now
    const elapsed = calm || !this.playing ? 3 : Math.max(0,(now-this.start)/1000)
    const t = Math.max(0,elapsed-this.delay)
    if (this.focused) this.aim(view,elapsed)
    const {position} = view.camera
    const toward = this.focused ? this.angle : Math.atan2(position.x-bot.position.x,position.z-bot.position.z)
    const angle = toward-this.facing
    const look = this.turning ? smoothstep(elapsed,this.delay*.7,this.delay+.44) : 1
    const returnToWork = this.focused ? 0 : smoothstep(t,1.72,2.25)
    const facing = this.facing+look*Math.atan2(Math.sin(angle),Math.cos(angle))
    bot.pose(t,(facing-bot.rotation.y)*(1-returnToWork))
    this.positionLabel(view,calm && (this.focused || this.playing || this.bubble) ? 1 : smoothstep(t,.12,.34)*(1-smoothstep(t,2.12,2.46)))
    if (t>=2.46 && this.playing) {
      this.playing = false
      if (!this.focused && calm) this.hide = setTimeout(()=>this.clear(),2450)
      else if (!this.focused) this.clear()
    }
    return this.playing
  }
}