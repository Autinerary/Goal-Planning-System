import {Kit, TAU} from './kit.js'
import {joint, legPair} from './motion.js'
import {grassY, hillY, bridge, eastBridge, landings, flag, post} from './coast.js'
import {flowers, tree, bush} from './clouds.js'

// Shared palette for the buildings and their foundations.
const bronze='#d58937', brass='#ffbe42', milk='#fff1ce', blue='#285078', timber='#8a4f33'
export const libraryAt = [-9.76,-.2], lightAt = [12.37,-1.85], domeAt = [-4.22,-5.67]

function windowArch(k,x,y,z,w,h,paint) {
  k.box(x,y+(h-w/2)/2,z,w,h-w/2,.056,paint)
  k.beam([x,y+h-w/2,z-.03],[x,y+h-w/2,z+.03],w/2,paint,w/2,16)
}
function arch(k,x,y,z,w,h,glass='#60c0d6') {
  windowArch(k,x,y,z,w+.14,h+.1,'#fff7dd')
  windowArch(k,x,y+.048,z+.037,w,h-.058,glass)
  k.box(x,y+.52*h,z+.084,w,.04,.04,milk)
  k.box(x,y+.49*h,z+.083,.04,h-.085,.04,milk)
  k.box(x,y,z+.04,w+.23,.09,.2,'#fff4d2')
}
function stairs(k,width,z,n=3) {
  for(let i=0;i<n;i++) {
    const h=.12*(n-i)
    k.box(0,h/2,z+i*.17,width+i*.12,h,.29,i%2?'#f9d996':milk)
  }
}
function campusObservatory(k) {
  // Stepped circular telescope house, with a copper shutter, brass rims and a
  // separate, angled optical tube. It is part of the landscape, not a reward.
  k.drum(0,.14,0,2.04,2.12,.28,'#ba8157',24)
  k.drum(0,.32,0,2.02,2.12,.16,milk,24)
  k.drum(0,1.36,0,1.67,1.7,1.94,'#ffd78d',32)
  k.drum(0,.59,0,1.77,1.77,.35,'#c5714e',32)
  k.drum(0,.79,0,1.79,1.79,.1,'#ffebad',32)
  for(let i=1;i<12;i++) {
    k.at(0,0,0,i*TAU/12,1,b=>{
      arch(b,0,1.03,1.674,.386,.873,'#3a87ac')
      b.box(.42,1.53,1.64,.11,1.51,.14,milk)
    })
  }
  windowArch(k,0,.36,1.691,.96,1.6,blue)
  windowArch(k,0,.39,1.733,.72,1.38,'#ad5e3e')
  k.rock(.22,.97,1.805,.066,.066,.06,brass)
  k.drum(0,2.29,0,1.91,1.77,.21,blue,32)
  k.drum(0,2.455,0,1.88,1.93,.13,brass,32)
  k.drum(0,2.6,0,1.76,1.87,.18,'#165467',32)
  k.ball(0,2.56,0,1.73,1.71,1.73,'#2888a7')
  for (let angle=0;angle<TAU-.1;angle+=TAU/8) {
    k.at(0,2.56,0,angle,1,b=>{
      const section=i=>[0,1.74*Math.sin(i*Math.PI/16),1.74*Math.cos(i*Math.PI/16)]
      for(let j=0;j<8;j++) b.beam(section(j),section(j+1),.043,'#174666')
    })
  }
  k.ring(0,2.66,0,1.765,.072,'#ffc453')
  k.drum(0,4.26,0,.24,.44,.22,bronze)
  flag(k,0,4.33,0,1.28,'#ff5e3e',-1)
  k.at(0,3.1,0,1.02,1,b=>{
    const p=d=>[0,d*.4,d]
    b.beam(p(.73),p(2.44),.535,blue)
    b.beam(p(1.77),p(3.04),.372,'#e38d3e',.476,18)
    b.beam(p(1.75),p(1.93),.59,brass,.59,20)
    b.beam(p(2.83),p(3.19),.57,'#214775',.57,20)
    b.beam(p(3.15),p(3.24),.58,brass,.58,20)
    b.beam(p(3.23),p(3.27),.445,'#66f3eb',.445,20)
  })
  stairs(k,1.1,1.79)
}

function startPlot(k) {
  k.drum(0,.075,0,2.22,2.31,.15,'#a97651',26)
  k.drum(0,.17,0,2.18,2.25,.08,'#ffdc93',26)
  for(let i=0;i<26;i++) {
    const a=i*TAU/26
    k.box(1.994*Math.sin(a),.233,1.994*Math.cos(a),.455,.09,.375,i%2?'#fff3bc':'#ffecb5',a)
  }
}
function site(k) {
  startPlot(k)
  k.drum(0,.22,0,1.77,1.82,.057,'#9dcafa',26)
  for(let i=0;i<9;i++) {
    const a=i*TAU/9
    k.box(1.38*Math.sin(a),.264,1.38*Math.cos(a),.46,.042,.14,'#fff9d2',a)
  }
  for(const side of [-.59,.59]) k.box(side,1.03,0,.132,1.88,.155,timber)
  k.box(0,1.37,0,1.97,1.093,.19,'#a15a36')
  k.box(0,1.37,.11,1.76,.86,.101,'#ffedac')
  k.box(0,1.99,0,2.14,.17,.43,'#e47941')
  k.box(0,1.394,.19,.97,.58,.045,blue)
  for(const s of [-1,1]) k.box(s*.218,1.44,.233,.367,.452,.07,'#fff9da',s*.095,s*.135)
  flowers(k,-.69,.26,.5,1.48,'#ff937f'); flowers(k,.3,.26,.748,.94,'#ffbf45')
  bush(k,.84,.228,-.22,.42)
  flag(k,-.64,1.95,0,1.22,'#f86c38')
}
function hall(k) {
  startPlot(k)
  k.box(0,.42,0,3.26,.41,2.52,'#bd7654')
  k.box(0,1.43,0,3.01,1.96,2.21,'#fbc16d')
  k.box(0,.7,0,3.1,.16,2.3,'#fff0bd')
  for (const s of [-1,1]) {
    for (const dx of [.57,1.46]) {
      k.drum(s*dx,1.45,1.23,.102,.135,1.98,milk,12)
      k.box(s*dx,2.31,1.23,.31,.155,.33,milk)
      k.box(s*dx,.61,1.23,.33,.21,.33,milk)
    }
    arch(k,s,1.03,1.115,.42,.964,'#4285a3')
    k.at(0,0,0,s*Math.PI/2,1,b=>{
      arch(b,.48,1,1.51,.47,1.1); arch(b,-.48,1,1.51,.47,1.1)
    })
    bush(k,s*1.5,.2,1.31,.436)
    flowers(k,s*1.4,.24,1.62,1.24,'#fe7653')
  }
  windowArch(k,0,.452,1.14,.837,1.64,'#4a4e61')
  windowArch(k,0,.468,1.196,.62,1.46,'#ab5633')
  k.rock(.218,1.089,1.27,.061,.07,.07,brass)
  k.box(0,2.424,.12,3.56,.172,2.876,milk)
  for(const s of [-1,1]) {
    k.tri([-1.7,2.48,s*1.387],[1.7,2.48,s*1.387],[0,3.59,s*1.387],'#f28f4c')
    k.box(s*.914,3.03,0,2.224,.155,3.164,'#dd4d32',0,-s*.578)
    k.box(s*.914,3.03,1.589,2.26,.16,.09,'#fff5c8',0,-s*.578)
    for(let i=0;i<9;i++) k.box(s*.914,3.121,i*.36-1.42,2.226,.072,.092,'#ff8957',0,-s*.578)
    k.box(s*.174,2.92,1.48,.345,.43,.114,milk,s*.145,s*.09)
  }
  k.beam([0,3.7,-1.63],[0,3.7,1.63],.1,'#be3b2b')
  k.box(-1.01,3.37,-.76,.39,1,.39,'#d57952'); k.box(-1.01,3.88,-.76,.5,.19,.5,milk)
  stairs(k,1.06,1.41,4)
}
function garden(k) {
  startPlot(k)
  k.drum(0,.23,0,1.84,1.85,.093,'#a59ce5',28)
  for(const side of [-1,1]) {
    tree(k,side*1.17,.25,-.71,side>0?1.25:.89,true)
    k.box(side*.83,1.18,.66,.11,1.9,.14,milk)
    bush(k,side*1.3,.25,.44,.65)
    flowers(k,side*1.27,.27,1,1.61,'#ff776c')
    flowers(k,side*.83,.27,1.49,1.02,'#fff287')
  }
  k.ring(0,2.083,.665,.83,.09,'#fff4c6',true)
  for(let i=0;i<11;i++) {
    const a=i*.316
    k.puff(.824*Math.cos(a),2.07+.826*Math.sin(a),.674,.192,.19,.189,i%2?'#abc8ff':'#c2acff',a)
    k.rock(.824*Math.cos(a),2.15+.826*Math.sin(a),.812,.11,.118,.112,i%2?'#ffad80':'#fff8df',a)
  }
  for(let i=0;i<5;i++) k.rock(Math.sin(i*4)*.13,.3,.2+i*.354,.34,.13,.225,'#ffe2a9',1.25)
  k.box(0,.72,-.83,1.51,.14,.5,timber)
  k.box(0,.985,-1.02,1.51,.343,.137,'#bd6e33')
  for(const side of [-1,1]) k.box(.48*side,.548,-.83,.12,.495,.38,bronze)
}
function foundation(k) {
  k.drum(0,.114,0,1.37,1.54,.228,'#968173',18)
  k.drum(0,.29,0,1.23,1.43,.17,milk,18)
  k.drum(0,.415,0,.95,.99,.14,'#c9956b')
  flag(k,-.26,.49,-.13,1.96,'#f76441')
  k.rock(.27,.59,.29,.42,.35,.34,'#a18d81')
  flowers(k,-1.14,.1,.84,1.32)
  post(k,.865,.34,.333)
}
function lighthouse(k,colour) {
  k.drum(0,.18,0,1.32,1.53,.36,'#a5826c',20)
  k.drum(0,.39,0,1.34,1.42,.15,milk,20)
  for(let j=0;j<5;j++) {
    k.drum(0,.848+j*.77,0,1.04-j*.108,1.148-j*.108,.77,j%2?colour:'#fff7dc',20)
  }
  windowArch(k,0,.48,1.092,.56,1.144,blue)
  k.rock(.152,.99,1.17,.062,.062,.064,'#ffd66c')
  k.ring(0,2.45,.873,.21,.072,brass,true)
  k.beam([0,2.45,.8],[0,2.45,.911],.2,blue)
  k.drum(0,4.37,0,1.11,.831,.24,blue,20)
  k.drum(0,4.54,0,1.13,1.16,.138,'#fac474',20)
  k.drum(0,5.086,0,.612,.612,.973,'#ffe36c',12)
  k.ball(0,5.05,0,.493,.5,.5,'#fff3ad')
  for(let i=0;i<12;i++) {
    const a=i*TAU/12
    if(i%2) k.drum(.66*Math.cos(a),5.108,.66*Math.sin(a),.063,.063,1.04,blue,7)
    k.drum(1.044*Math.cos(a),4.813,1.044*Math.sin(a),.03,.034,.46,blue,6)
  }
  k.ring(0,5,0,1.046,.04,blue)
  k.drum(0,5.64,0,.902,.907,.139,blue)
  k.drum(0,6.012,0,.146,.942,.66,colour)
  k.drum(0,6.477,0,.043,.061,.39,blue)
  k.ball(0,6.69,0,.135,.135,.135,brass)
  stairs(k,1,.99,4)
  flowers(k,-1.22,.08,.72,1.32,'#ff7866'); flowers(k,1.23,.09,.78,1.32)
}

function companion() {
  const k=new Kit(), coat='#ec7831'
  // A second reader is only present in the explicitly simulated shared session.
  k.ball(0,.53,0,.39,.524,.301,coat)
  k.ball(0,1.085,0,.538,.465,.408,coat)
  k.ball(0,.988,.268,.475,.292,.233,milk)
  for(const s of [-1,1]) {
    k.drum(s*.33,1.512,-.02,.028,.255,.544,coat,5)
    k.ball(s*.195,1.033,.482,.053,.064,.035,'#37263b')
    k.ball(s*.212,.11,.152,.184,.124,.26,'#492e32')
    k.box(.197*s,.483,.394,.432,.438,.078,'#378ab1',.41*s,.13*s)
    k.ball(.358*s,.403,.284,.107,.147,.124,'#5a3930')
  }
  k.ball(0,.878,.512,.086,.074,.063,'#362934')
  k.ball(.431,.385,-.106,.234,.547,.234,coat,-.76)
  k.ball(.741,.685,-.121,.173,.26,.162,milk,-.76)
  return k.bake('Reading buddy · simulation')
}

export function landmarks(scene) {
  const fixed=new Kit()
  fixed.at(domeAt[0],hillY,domeAt[1],.41,.94,campusObservatory)
  scene.add(fixed.bake('Cloud Valley observatory'))
  // Store alternatives as local meshes: only one version of each physical site
  // can be visible. Geometry is never allocated on save/reload/undo.
  const variants={}
  function version(slot,id,x,y,z,yaw,build) {
    const k=new Kit(); build(k)
    const mesh=k.bake(slot+' · '+(id || 'unplanned'))
    mesh.position.set(x,y,z)
    mesh.rotation.y=yaw
    mesh.visible=false
    mesh.userData.stop=['start','route','question'].indexOf(slot)
    scene.add(mesh)
    if (!variants[slot]) variants[slot]={}
    variants[slot][id]=mesh
  }
  for(const [id,build] of [['',site],['library',hall],['garden',garden]]) {
    version('start',id,libraryAt[0],grassY,libraryAt[1],.32,build)
  }
  version('route','',0,0,0,0,landings)
  for(const id of ['map','desk']) version('route',id,0,0,0,0,k=>bridge(k,eastBridge,id))
  for(const [id,colour] of [['',null],['break','#f04d35'],['tour','#2969a0']]) {
    version('question',id,lightAt[0],grassY,lightAt[1],-.26,colour ? k=>lighthouse(k,colour) : foundation)
  }
  const buddy=companion()
  buddy.position.set(.93,grassY+.055,8.74)
  buddy.rotation.y=.44
  buddy.visible=false
  scene.add(buddy)
  return {variants,buddy}
}

export function hare(scene) {
  const k=new Kit(), cream='#fffae6', rose='#fe9e86', dark='#392937', pumpkin='#f46627'
  k.ball(0,.563,0,.41,.494,.333,cream)
  k.ball(0,1.2,0,.538,.484,.484,cream)
  k.ball(0,.397,-.43,.179,.183,.172,cream)
  k.box(0,.607,-.345,.632,.642,.333,'#b46834')
  k.box(0,.788,-.451,.668,.281,.183,'#d2904b')
  k.box(0,.679,-.564,.116,.144,.041,brass)
  for(const s of [-1,1]) {
    k.ball(s*.384,.569,.08,.131,.234,.145,cream,.301*s)
    k.ball(s*.329,1.102,.369,.076,.044,.021,rose)
    k.ball(s*.105,1.082,.453,.136,.106,.069,'#fff7db')
  }
  k.ball(0,1.148,.529,.056,.042,.034,'#713d39')
  k.ring(0,.86,0,.401,.095,pumpkin)
  k.ball(-.35,.831,.234,.141,.145,.123,'#eb4c23')
  k.box(-.481,.69,.154,.18,.457,.104,pumpkin,-.14,-.56,.42)
  const torso=k.bake('Hare · path companion',{cast:false})
  const step=legPair(torso,'Paw',[.216,.16,.137],[.18,.158,.267],milk,.21)
  for(const s of [-1,1]) {
    k.ball(s*.241,1.91,-.052,.147,.547,.133,cream,-.172*s,-.086)
    k.ball(s*.252,1.965,.045,.089,.388,.052,rose,-.172*s,-.086)
  }
  const ears=joint(k,'Hare · ears',0,1.49,0)
  torso.add(ears)
  const body=Object.assign(torso,{stride(swing,lift) {
    step(swing,lift)
    ears.rotation.x=-.33*Math.abs(lift)-.09*swing
    ears.rotation.z=.08*swing
  }})
  const faces=[]
  for(const sleeping of [false,true]) {
    const face=new Kit()
    for (const s of [-1,1]) {
      if(sleeping) {
        face.beam([s*.155,1.251,.469],[s*.211,1.22,.454],.016,dark)
        face.beam([s*.211,1.22,.454],[s*.269,1.247,.413],.016,dark)
      } else {
        face.ball(s*.214,1.25,.445,.062,.087,.034,dark)
        face.ball(s*.214-.012,1.272,.479,.019,.021,.008,'#ffffff')
      }
    }
    const eyes=face.bake(sleeping?'Resting':'Ready',{cast:false})
    eyes.visible=!sleeping
    body.add(eyes); faces.push(eyes)
  }
  const plan=new Kit()
  for(const s of [-1,1]) {
    plan.box(s*.185,.547,.367,.399,.381,.053,'#f6c24a',s*.436,s*.137)
    plan.box(s*.185,.56,.401,.334,.31,.022,'#fff5cf',s*.436,s*.137)
    plan.beam([s*.08,.49,.487],[s*.251,.62,.413],.018,'#697acd')
  }
  plan.rock(.25,.62,.419,.041,.04,.035,'#ff7762')
  plan.box(0,.548,.43,.082,.382,.062,cream)
  const folded=plan.bake('Visit plan',{cast:false})
  body.add(folded)
  scene.add(body)
  return {body,faces,folded}
}