import {CatmullRomCurve3} from 'three'
import {Kit, vec, TAU, dice} from './kit.js'
import {ocean, sailboat} from './sea.js'

// Y is up. The coast contours and arched deck profiles also define the ground
// the hare can stand on. The water and the high ledges aren't walkable.
export const grassY = 1.78, hillY = 4.06
export const home = [1.6,2.12]
export const westBridge = {start:-6.55,end:.12,z:2.1,rise:.63}
export const eastBridge = {start:4.13,end:10.04,z:-.5,rise:.56}
export const bridgeY = (bridge,t) => grassY+.075+4*bridge.rise*t*(1-t)
export const jetty = {x:1.58,z:5.8,end:10.08}
export const meadow = {x:-9.8, z:.3, rx:4.72,rz:5.08, y:grassY,seed:2.4}
export const plaza = {x:1.6,z:1.2,rx:3.78,rz:5.67,y:grassY,seed:4.7}
export const cape = {x:12.45,z:-1.75,rx:3.82,rz:4.2,y:grassY,seed:.8}
export const hill = {x:-3.75,z:-5.35,rx:5.31,rz:3.54,y:hillY,seed:1.1}
const coastShape = (angle,seed) => 1+.052*Math.cos(3*angle+seed)+.044*Math.cos(5*angle+seed*3)+.021*Math.sin(8*angle+seed*2)
export function inland(isle,x,z,margin=.38) {
  const dx=(x-isle.x)/isle.rx, dz=(z-isle.z)/isle.rz
  return Math.hypot(dx,dz) < coastShape(Math.atan2(dz,dx),isle.seed)-margin/Math.min(isle.rx,isle.rz)
}

function bluff(k,isle,rng) {
  const {x,z,rx,rz,y,seed}=isle
  const count=48, contour=[]
  for(let i=0;i<count;i++) {
    const angle=TAU*i/count, c=Math.cos(angle), s=Math.sin(angle)
    const shape=coastShape(angle,seed)
    const r=(plus,height)=>[x+c*(shape*rx+plus),height,z+s*(shape*rz+plus)]
    const beach=.52+.93*Math.pow(.5+.5*Math.sin(3*angle+seed),2)+rng()*.12
    const slope=.46+.17*Math.sin(angle*5+seed)
    const shin=.12+.18*rng(), soil=.61+.16*rng()
    contour.push([
      r(beach+1.05,.011), r(beach+.31,.018), r(beach+.23,.028), r(beach,.058),
      r(beach*.78,.21+rng()*.07),r(.35,.32),r(.2,y*slope),r(.04,y*soil),
      r(.13,y-.32),r(.09,y-.13), r(0,y),r(-.28,y),r(-.72,y),
    ])
    if (i%3===0) {
      const at=r(beach*.62,.26)
      k.rock(...at,shin+.1,shin,shin*1.23,i%6 ? '#dcac77' : '#d79665',angle)
      k.rock(at[0]+.24,.27,at[2]+.27,.11,.07,.1,'#ffedaf')
    }
    if (i%5===1) {
      const a=r(.17,.52)
      k.rock(...a,.27+rng()*.19,.66+rng()*.44,.42+rng()*.35, i%2 ? '#a16e60' : '#a48171',-angle,.19)
    }
  }
  const colours=[
    ['#41d2c7','#54d9ca','#4dd0c8'],['#cdfff1','#7ceadd','#f8fff5','#fcfff3'],['#a2edcf','#97efd3'],
    ['#ffc87b','#ffd58e','#ffe2a3'],['#f6b96c','#ffce7f','#ffd687'],
    ['#ba795d','#bb8269','#a47260','#cd8761'],['#99635c','#b37c67','#ca8464','#996351'],
    ['#996450','#a76751','#8e604e'],['#598d50','#608c42','#599450'],
    ['#a4d858','#acdf63','#bee35e'],['#acd758','#a5d457','#add961'],['#9fd457','#9cce53','#9acf54'],
  ]
  for(let i=0;i<count;i++) {
    const a=contour[i], b=contour[(i+1)%count]
    for (let j=0;j<colours.length;j++) {
      const palette=colours[j]
      k.quad(a[j],a[j+1],b[j+1],b[j],palette[Math.floor(palette.length*rng())])
    }
    k.tri([x,y,z],b[12],a[12],'#9cd155')
  }
}

function path(k,coords,width,y=grassY+.018) {
  const spline=new CatmullRomCurve3(coords.map(([x,z])=>vec(x,y,z)))
  const count=Math.ceil(spline.getLength()*3.3)
  let last
  for (let i=0;i<=count;i++) {
    const centre=spline.getPointAt(i/count), tangent=spline.getTangentAt(i/count)
    const across=vec(-tangent.z,0,tangent.x).multiplyScalar(width/2)
    const points=[-1.12,-1,1,1.12].map(s=>centre.clone().addScaledVector(across,s).toArray())
    if (last) for(let j=0;j<3;j++) k.quad(last[j],last[j+1],points[j+1],points[j],j===1 ? '#f9d481' : '#dfb768')
    if (i%2===0) {
      const p=centre.clone().addScaledVector(across,.56*Math.sin(i*12.9))
      k.rock(p.x,y+.016,p.z,.14,.025,.095,'#ffeca1',i)
    }
    last=points
  }
}

export function pine(k,x,y,z,s,shade=0) {
  k.at(x,y,z,shade*.5,s,b=>{
    b.rock(0,.015,0,.59,.047,.48,'#6bab49')
    b.drum(0,.62,0,.113,.18,1.32,'#815036',7)
    const sets=[['#23694f','#27835a','#44a664'],['#147568','#209571','#6cc863'],['#18635c','#27876e','#399d79']]
    const coats=sets[shade%sets.length]
    for(let j=0;j<3;j++) {
      b.drum(0,1.26+j*.57,0,.045,.92-j*.166,1.42,coats[j],8,j*.6)
    }
  })
}
export function tree(k,x,y,z,size,blossom=false) {
  const tones=blossom ? ['#e86d73','#f4818b','#ffaca3','#ffbdad'] : ['#418f45','#5db241','#7bc637','#9bd53a']
  k.at(x,y,z,.6,size,b=>{
    b.drum(0,.73,0,.11,.18,1.58,'#824c37',7)
    for(const dir of [-1,1]) b.beam([0,.72,0],[dir*.56,1.43,.05],.1,'#794d37',.06)
    b.rock(.05,1.53,-.29,1.08,.91,.92,tones[0])
    b.rock(.53,1.81,.15,.75,.86,.76,tones[1],.43)
    b.rock(-.58,1.72,.25,.78,.68,.79,tones[2],1.84)
    b.rock(-.13,2.25,-.14,.9,.78,.84,tones[3],2.11)
    if(blossom) for(let i=0;i<7;i++) b.rock(.74*Math.cos(i*4),1.86+.38*Math.sin(i*7),.8*Math.sin(i*4),.14,.13,.12,'#ffe2ba',i)
  })
}
export function bush(k,x,y,z,r,col='#66b636') {
  k.rock(x,y+r*.29,z,r,r*.68,r*.82,'#368a4d',x)
  k.rock(x+r*.45,y+r*.35,z+r*.1,r*.64,r*.72,r*.71,col,z)
  k.rock(x-r*.3,y+r*.66,z-.07,r*.73,r*.66,r*.77,col,x+2)
}
export function flowers(k,x,y,z,s=1,colour='#ff835a') {
  for(let i=0;i<3;i++) {
    const a=x+.17*(i-1)*s, b=z+.11*(i%2)*s, height=(i===1?.36:.21)*s
    k.beam([a,y,b],[a,y+height,b],.023*s,'#328357')
    k.rock(a,y+height,b,.114*s,.105*s,.11*s,i===2?'#fff5d1':colour,i)
    k.rock(a,y+height+.072*s,b,.052*s,.05*s,.06*s,'#ffcf45')
  }
}
export function flag(k,x,y,z,height,paint,dir=1) {
  k.beam([x,y,z],[x,y+height,z],.041,'#7b4838')
  k.rock(x,y+height,z,.09,.09,.09,'#ffbf52')
  const a=y+height-.08
  k.quad([x,a,z],[x+.58*dir,a-.07,z+.14],[x+.58*dir,a-.57,z+.14],[x,a-.5,z],paint)
  k.tri([x+.58*dir,a-.07,z+.14],[x+1.16*dir,a-.21,z],[x+.58*dir,a-.57,z+.14],paint)
}
function gem(k,x,y,z,scale) {
  k.at(x,y,z,.15,scale,b=>{
    for(const [xx,zz,size,c] of [[.18,-.17,1.14,'#728eee'],[-.24,.08,.77,'#55d3d7'],[.35,.22,.48,'#a291f6']]) {
      b.drum(xx,size*.43,zz,.24*size,.16*size,size*.89,c,5)
      b.drum(xx,size*1.06,zz,.01,.24*size,size*.4,'#b2fff3',5)
    }
  })
}
export function post(k,x,y,z,lamp=false) {
  k.drum(x,y+.41,z,.088,.117,.94,'#88492c',9)
  k.drum(x,y+.89,z,.107,.112,.09,'#fac47e',9)
  k.drum(x,y+.7,z,.12,.12,.12,'#e8b454',9)
  if(lamp) {
    k.drum(x,y+.97,z,.157,.12,.13,'#26455a',6)
    k.drum(x,y+1.18,z,.137,.11,.33,'#ffe08a',6)
    k.drum(x,y+1.42,z,.035,.21,.2,'#205066',6)
    k.rock(x,y+1.54,z,.057,.06,.057,'#fdbd45')
  }
}
function rope(k,a,b) {
  const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2-.12,(a[2]+b[2])/2]
  k.beam(a,mid,.035,'#bd7541')
  k.beam(mid,b,.035,'#c58d56')
}

export function bridge(k,span,which='wood') {
  const {start,end,z}=span, breadth=.95
  const n=18, dx=(end-start)/n, deck=which==='desk'?['#ffcf83','#e8b575']:['#de9654','#e7aa68']
  const point=(i,side,off=0)=>[start+i*dx,bridgeY(span,i/n)+off,z+side*breadth]
  for(let i=0;i<n;i++) {
    const y=bridgeY(span,(i+.5)/n), a=point(i,0), b=point(i+1,0)
    k.box((a[0]+b[0])/2,y-.077,z,dx*.98,.15,2.18,deck[i%2],0,Math.atan2(b[1]-a[1],dx))
    for(const side of [-1,1]) k.beam(point(i,side,-.23),point(i+1,side,-.23),.125,'#8e5338')
  }
  for(const side of [-1,1]) {
    for(let i=0;i<=n;i+=3) {
      const [x,y,zz]=point(i,side)
      post(k,x,y,zz,which==='desk' && i%6===0)
      if(i<n) {
        rope(k,point(i,side,.71),point(i+3,side,.71))
        k.beam(point(i,side,.37),point(i+3,side,.37),.05,'#a76339')
      }
      if(i===3 || i===n-3) {
        k.drum(x,(y-.22)*.5,zz,.154,.19,y,'#693a32',8)
        k.beam([x,.77,zz],point(i===3 ? 8:10,side,-.19),.095,'#80452b')
      }
    }
  }
}
export function landings(k) {
  const {start,end,z}=eastBridge
  for (const [x,sign] of [[start,1],[end,-1]]) {
    for(let i=0;i<4;i++) k.box(x+sign*.29*i,grassY+.015,z,.276,.186,2.17,i%2 ? '#d3995c':'#e8ad67')
    for(const s of [-1,1]) {
      post(k,x+sign*.84,grassY+.06,z+s*.93)
      k.drum(x+sign*.84,grassY*.5,z+s*.93,.15,.18,grassY,'#855437',8)
    }
  }
  for(let i=0;i<5;i++) {
    const x=5.79+i*.68
    k.drum(x,.085,z,.13,.15,.2,'#fff7d7',10)
    k.drum(x,.23,z,.07,.13,.14,'#f67a43',10)
  }
}
function pier(k) {
  const {x,z,end}=jetty
  const step=(end-z)/14
  for(let n=0;n<14;n++) k.box(x,grassY-.045,z+(n+.5)*step,2.45,.18,step*.953,n%3?'#d69553':'#f1aa5d')
  k.box(x,grassY-.18,end-.06,2.5,.23,.21,'#8c4b31')
  for(const side of [-1,1]) {
    const xx=x+1.08*side
    k.box(xx,grassY-.19,(z+end)/2,.21,.21,end-z,'#834d35')
    for(let j=0;j<4;j++) {
      const zz=z+.12+j*1.326
      k.drum(xx,grassY*.5,zz,.15,.18,grassY+.1,'#773c29',8)
      post(k,xx,grassY,zz,j===3)
      if(j<3) rope(k,[xx,grassY+.71,zz],[xx,grassY+.71,zz+1.326])
    }
  }
  k.ring(x-.79,grassY-.28,end+.08,.3,.078,'#ea572a',true)
  for(const dx of [-.79,.79]) k.rock(x+dx,0,end,.57,.09,.34,'#ccfff9')
}

// Level out before the cliff lip: the last half is a timber landing.
export const stairs = {x:1.24,z:-.72,dx:-1.33,dz:-4.05}
export const stairY = t => grassY+.05+(hillY-grassY)*Math.min(1,2*t)
function slope(k) {
  const {x,z,dx,dz}=stairs
  const yaw=Math.atan2(dx,dz), len=Math.hypot(dx,dz)
  k.at(x,0,z,yaw,1,b=>{
    const n=22
    for(let j=0;j<n;j++) {
      const y=stairY((j+.5)/n)
      b.box(0,y-.135,(j+.5)*len/n,1.84,.27,len/n+.02,j%2?'#c07b49':'#e4a364')
    }
    for(const side of [-.84,.84]) {
      for(let j=0;j<5;j++) {
        const t=j/4
        post(b,side,stairY(t),len*t)
        if(j<4) b.beam([side,stairY(t)+.75,len*t],[side,stairY(t+.25)+.75,len*(t+.25)],.067,'#c37338')
      }
    }
  })
}
function cascade(k,rng) {
  const x=-3.35
  k.rock(x,hillY+.04,-2.79,1.21,.13,1.27,'#5edcea')
  for(let i=0;i<14;i++) {
    const xx=x-1+i*.147, zz=-1.35+.12*Math.sin(.71*i)
    const paint=['#85f2f0','#51c7e3','#c3fcfb','#57cfdf','#64d9ed'][i%5]
    k.box(xx,hillY,-2.01,.17,.17,1.35,paint)
    k.box(xx,hillY-.13,zz,.18,.52,.19,paint,0,0,-.55)
    k.box(xx,hillY*.47,zz+.41,.17,hillY,.2,paint,0,0,-.138)
    k.rock(xx,hillY+.065,zz-.03,.14,.076,.14,'#efffff')
    k.rock(xx,.14,zz+.84,.23,.13+rng()*.35,.52,'#d4fffc')
    k.rock(xx,.055,zz+1.17,.27,.09,.56,'#91ecf2')
    if(i%3===1) k.rock(xx,.59+rng()*.43,zz+1.06,.072,.105,.072,'#f8ffff')
  }
  for(const s of [-1,1]) for(let j=0;j<4;j++) {
    k.rock(x+s*(1.15+.18*rng()),.52+j*1.04,-1.65,.42,.88,.54,j%2?'#7f7781':'#967768',j)
  }
}
function court(k) {
  const [x,z]=home
  k.drum(x,grassY+.035,z,1.95,2.04,.12,'#ba8d5c',32)
  for (let i=0;i<28;i++) {
    const a=i*TAU/28
    k.box(x+Math.sin(a)*1.72,grassY+.104,z+Math.cos(a)*1.72,.371,.081,.41,['#fee7b4','#fbdfa4','#fff2cc'][i%3],a)
  }
  k.drum(x,grassY+.088,z,1.52,1.52,.109,'#ffe7b4',32)
  k.ring(x,grassY+.142,z,1.41,.03,'#c89358')
  k.ring(x,grassY+.143,z,1.24,.019,'#cd9454')
}
export function coast(scene) {
  ocean(scene)
  const k=new Kit(), rng=dice(175647)
  const obstacles=[]
  for(const island of [meadow,plaza,cape,hill]) bluff(k,island,rng)
  path(k,[[-6.55,2.1],[-7.45,2.03],[-9.5,2.44],[-10,1.47]],1.33)
  path(k,[[1.6,2.1],[1.26,4.3],[1.58,5.94]],1.43)
  path(k,[[1.6,2.1],[1.35,.05],[1.24,-.73]],1.49)
  path(k,[[1.6,2.08],[3.12,1.17],[3.48,-.09],[4.23,-.5]],1.35)
  path(k,[[9.73,-.52],[10.97,.15],[12.5,-.35],[12.5,-1.64]],1.35)
  path(k,[[-.05,-4.75],[-1.42,-4.96],[-2.24,-4.46],[-3.91,-4.18]],1.27,hillY+.024)
  court(k); cascade(k,rng); pier(k); slope(k); bridge(k,westBridge)
  const grove=[
    [-13.36,-1.43,.84,0],[-12.31,-2.71,1.23,2],[-11,-3.53,1.01,1],[-9.18,-3.36,.74,2],
    [-7.67,-2.41,1.03,4],[-6.51,-1.1,.91,0],[-6.26,.13,.63,2],[-13.45,1.78,.82,3],
    [-12.42,3.14,.73,0],[-7.91,3.65,.59,1],[-11.7,4.02,.48,1],
    [-.83,4.11,.62,1],[-.06,4.94,.52,0],[3.62,4.14,.77,3],[4.47,2.79,.52,2],
    [3.99,-1.84,.85,0],[2.67,-2.74,.88,1],[2.06,-2.19,.5,2],
    [9.9,-3.28,.81,1],[10.86,-4.25,.92,2],[13.87,-4.66,1.06,0],[14.91,-3.44,1,3],
    [15.11,-1.18,.75,1],[14.29,.71,.6,0],[13.31,1.15,.46,1],
    [-7.71,-5.62,.98,0,1],[-6.82,-4.28,.85,1,1],[-6.82,-6.72,1.25,2,1],
    [-5.65,-7.63,.75,0,1],[-1.75,-7.62,1.01,0,1],[-.24,-6.99,.87,1,1],[-.58,-3.77,.49,2,1],
  ]
  for (const [x,z,s,t,high] of grove) {
    const y=high?hillY:grassY
    if(t<3) pine(k,x,y,z,s,t); else tree(k,x,y,z,s,t===4)
    obstacles.push([x,z,s*.46+.16])
    bush(k,x+s*.42,y,z+.19,s*.46)
  }
  for(const [island,count] of [[meadow,41],[plaza,27],[cape,25],[hill,19]]) {
    for(let i=0;i<count;i++) {
      const a=i*TAU/count, r=.72+rng()*.15
      const x=island.x+Math.cos(a)*island.rx*r, z=island.z+Math.sin(a)*island.rz*r
      if (Math.abs(z-2.1)<1.23 && x>-8 && x<1 || Math.abs(z+.5)<1.2 && x>2 && x<11 ||
        Math.abs(x-1.6)<1.25 && z>4 || Math.abs(x-.64)<1.58 && z<-1.34 ||
        z>-3.34 && z<-1.16 && Math.abs(x+3.35)<1.56 || !inland(island,x,z,.28)) continue
      const y=island.y+.02
      if(i%5===0) bush(k,x,y,z,.31+.28*rng(),i%3?'#66b432':'#7cba39')
      else if(i%3===1) flowers(k,x,y,z,.7+.55*rng(),['#ffe058','#fe8466','#fffde6','#f96986'][i%4])
      else for(let j=0;j<4;j++) {
        k.rock(x+.09*j,y+.09,z,.041,.09+rng()*.12,.041,j%2?'#60a642':'#7eb731',j,.4*(j-2))
      }
    }
  }
  for(const [x,z,s] of [[-12.88,.52,.86],[-8.75,4.54,.55],[3.69,2.74,.87],[13.82,.96,.51],[10.67,1.22,.7]]) gem(k,x,grassY,z,s)
  for(const [x,z] of [[-.16,3.98],[.42,-1.07],[2.92,3.9],[-7.73,1.17],[11.5,.96],[-12.4,2.8]]) flowers(k,x,grassY,z,1.02,'#ff8461')
  for(const [x,z,r] of [[-15.35,3.5,.88],[-14.41,4,.57],[-4.12,5.07,.52],[-4.87,5.61,.39],[-1.8,6.46,.74],[-.92,6.65,.47],[6.34,4.04,.68],[6.69,4.75,.44],[10.82,3.21,.65],[16.12,.9,1.04],[17.14,.72,.5],[4.02,-8.6,1.04],[-13.01,-8,.85]]) {
    k.rock(x,.04,z,r*1.45,.082,r*1.3,'#bbfae7')
    k.rock(x,.11,z,r*1.21,r*.77,r,'#697786',x,.16)
    k.rock(x-.15*r,.3*r,z-.08,r*.92,r*.7,r*.86,'#929089',z,-.1)
  }
  sailboat(k,-16.22,-7.22,.55,.98,'#f05a3c')
  sailboat(k,9.25,7.12,-.56,.75,'#ff714c')
  sailboat(k,1.4,-18,2.18,.71,'#efb544')
  sailboat(k,-10,16,2.62,.66,'#ff9d44')
  const land=k.bake('Campus Cove · cliffs, trees, waterfall and pier')
  scene.add(land)
  return {land,obstacles}
}