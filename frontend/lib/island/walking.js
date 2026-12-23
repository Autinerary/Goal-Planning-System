import {grassY,hillY,home,plaza,meadow,hill,cape,inland,westBridge,eastBridge,bridgeY,stairs,stairY,jetty} from './coast.js'
import {domeAt,lightAt,libraryAt} from './landmarks.js'

const stairLength = Math.hypot(stairs.dx,stairs.dz)
// Quarter-unit grid shared by pointer routing and the walkable surface.
const cell=.25, cols=136, rows=88
const pointX=i=>(i%cols)*cell-16, pointZ=i=>Math.floor(i/cols)*cell-10
const directlyReachable=(a,b,length)=>Math.abs(a-b)<Math.max(.22,1.22*length+.035)

export class Footpaths {
  constructor(obstacles) {
    this.obstacles=[...obstacles,[...domeAt,2.1],[...libraryAt,2.15],[...lightAt,1.53],[-3.36,-2.7,1.2]]
  }
  height(x,z) {
    if (Math.abs(x-jetty.x)<.78 && z>=jetty.z-.04 && z<=jetty.end-.22) return grassY+.05
    for(const span of [eastBridge,westBridge]) {
      if(x<span.start || x>span.end || Math.abs(z-span.z)>.71) continue
      if (span===eastBridge && !this.crossing) {
        return x<span.start+.69 || x>span.end-.69 ? grassY+.108 : NaN
      }
      const length=span.end-span.start
      return bridgeY(span,(x-span.start)/length)
    }
    const dx=x-stairs.x, dz=z-stairs.z
    const t=(dx*stairs.dx+dz*stairs.dz)/(stairLength**2)
    const side=(dx*stairs.dz-dz*stairs.dx)/stairLength
    if(t>=0 && t<=1 && Math.abs(side)<=.608) return stairY(t)
    if(t>=0 && t<=.91 && Math.abs(side)<1.04) return NaN
    for (const [cx,cz,r] of this.obstacles) if((cx-x)**2+(cz-z)**2 < r*r) return NaN
    if (inland(hill,x,z)) return hillY+.03
    if (!inland(meadow,x,z) && !inland(plaza,x,z) && !inland(cape,x,z)) return NaN
    return grassY+(Math.hypot(x-home[0],z-home[1])<1.95 ? .15 : .027)
  }
  setCrossing(present) {
    if(this.crossing===present) return
    this.crossing=present
    this.heights=Float32Array.from({length:cols*rows},(_,i)=>this.height(pointX(i),pointZ(i)))
  }
  // A direct key step slides along obstacles instead of entering a building,
  // falling into the sea, or jumping up a cliff from a lower terrace.
  move(point,dx,dz) {
    const [x,y,z]=point
    for(const [a,b] of [[dx,dz],[dx,0],[0,dz]]) {
      if(!a && !b) continue
      const next=this.height(x+a,z+b)
      if (directlyReachable(y,next,Math.hypot(a,b))) return [x+a,next,z+b]
    }
    return point
  }
  nearest(x,z,limit) {
    let closest=-1, best=limit*limit
    for(let i=0;i<this.heights.length;i++) {
      if(!Number.isFinite(this.heights[i])) continue
      const d=(x-pointX(i))**2+(z-pointZ(i))**2
      if(d<best) { best=d; closest=i }
    }
    return closest
  }
  // Only invoked for an intentional tap. Never interpolate straight through an
  // island, cut a corner across water, or invent a bridge from the task count.
  route(from,x,z) {
    const start=this.nearest(from[0],from[2],.5), end=this.nearest(x,z,1.14)
    if(start<0 || end<0) return null
    const prev=new Int16Array(this.heights.length).fill(-1)
    const queue=new Int16Array(this.heights.length)
    let first=0,last=0
    queue[last++]=start
    prev[start]=start
    while(first<last && prev[end]===-1) {
      const i=queue[first++], y=this.heights[i]
      for(const shift of [1,-1,cols,-cols,cols+1,cols-1,-cols+1,-cols-1]) {
        const j=i+shift
        if(prev[j]!==-1 || !directlyReachable(y,this.heights[j],cell)) continue
        if(Math.abs(shift)>1 && Math.abs(shift)!==cols) {
          const a=shift>0?cols:-cols
          if(!directlyReachable(y,this.heights[i+a],cell) || !directlyReachable(y,this.heights[j-a],cell)) continue
        }
        prev[j]=i
        queue[last++]=j
      }
    }
    if(prev[end]<0) return null
    const points=[]
    for(let i=end;i!==start;i=prev[i]) points.push([pointX(i),this.heights[i],pointZ(i)])
    return [from,...points.reverse()]
  }
}