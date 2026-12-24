// Enamel field robots, in the same tool/colour order as the illustrated crew.
// The stand stays level. The robot can step, turn, nod and wave independently.
import { Group, MathUtils } from 'three'
import { Kit } from './kit.js'
import { joint, legPair, Stride } from './motion.js'
import { team } from './team.js'

const navy='#16354b', porcelain='#fff3d3', gold='#ffbe42', aqua='#8dfff4'
const {smoothstep} = MathUtils

function helmet(i, paint) {
  const k = new Kit()
  k.ball(0,1.187,0,.627,.469,.484,porcelain)
  k.ball(0,1.18,.241,.548,.373,.354,navy)
  k.beam([.103,1.49,-.09],[.182,1.874,-.09],.032,navy)
  k.ball(.186,1.836,-.09,.101,.102,.1,paint)
  for (const s of [-1,1]) k.ball(s*.582,1.198,0,.121,.215,.191,paint)
  if (i===1) {
    k.ball(0,1.469,0,.595,.289,.472,paint)
    k.ball(0,1.475,.212,.651,.048,.535,gold)
  } else if (i===4) {
    k.ring(.195,1.199,.601,.184,.032,gold,true)
    k.beam([.329,1.06,.604],[.514,.783,.57],.037,gold)
  }
  const neck=.875
  const head=joint(k,'Helmet',0,neck,0)
  head.castShadow=true
  for (const s of [-1,1]) k.ball(s*.195,0,0,.071,.109,.04,aqua)
  const eyes=k.bake('Eyes',{cast:false,unlit:true})
  eyes.position.set(0,1.206-neck,.565)
  for (const s of [-1,1]) {
    k.beam([0,0,0],[s*.054,.009,0],.014,aqua)
    k.beam([s*.05,.008,0],[s*.095,.039,0],.014,aqua)
  }
  const smile=k.bake('Smile',{cast:false,unlit:true})
  smile.position.set(0,1.015-neck,.568)
  head.add(eyes,smile)
  return {head,eyes,smile}
}

function chest(i, paint) {
  const k = new Kit()
  k.ball(0,.6,0,.408,.429,.35,paint)
  k.drum(0,.835,0,.284,.333,.13,navy)
  // The tool stays with the holding arm. The other hand is free to wave.
  k.beam([.35,.734,0],[.447,.547,.301],.115,porcelain,.107,10)
  k.ball(.441,.533,.333,.137,.123,.135,navy)
  switch(i) {
    case 0: // binoculars
      for(const s of [-1,1]) {
        k.beam([s*.16,.627,.25],[s*.16,.627,.628],.121,navy,.151,12)
        k.beam([s*.16,.627,.631],[s*.16,.627,.655],.098,aqua)
      }
      break
    case 1: // plan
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
    case 4: // notebook
      k.box(0,.543,.379,.49,.365,.074,'#70458b',0,-.136)
      k.box(0,.578,.417,.4,.21,.036,porcelain,0,-.136)
      break
    case 5: // spanner
      k.beam([.34,.238,.472],[.607,.865,.472],.058,'#89bfd2')
      for(const side of [-1,1]) k.beam([.6,.849,.47],[.68+side*.129,1.019-side*.051,.47],.067,'#acd6df')
      for(const v of [.51,.65]) k.box(0,v,.333,.38,.061,.06,gold)
  }
  return k.bake('Tool belt')
}

function wavingArm(paint) {
  const k = new Kit()
  k.ball(0,0,0,.108,.108,.108,porcelain)
  k.beam([0,0,0],[0,-.31,0],.113,porcelain,.094,10)
  const arm=k.bake('Shoulder',{cast:false})
  arm.position.set(-.35,.734,0)
  k.ball(0,0,0,.112,.112,.112,paint)
  k.beam([0,0,0],[0,-.29,0],.086,porcelain,.103,10)
  k.drum(0,-.19,0,.102,.108,.045,gold)
  k.ball(0,-.3,0,.135,.14,.128,navy)
  k.ball(.104,-.264,.043,.061,.074,.068,navy)
  k.ball(0,-.3,.116,.069,.071,.024,paint)
  const hand=k.bake('Waving hand',{cast:false})
  arm.add(hand)
  return {arm,hand}
}

export function robot(i) {
  const {name,paint}=team[i], k=new Kit()
  const root=new Group(), figure=new Group()
  root.name=name
  figure.name='Turning toward you'
  k.drum(0,.035,0,.54,.59,.07,navy,24)
  k.ring(0,.071,0,.51,.032,paint)
  const stand=k.bake('Station')
  const body=chest(i,paint)
  const {head,eyes,smile}=helmet(i,paint)
  const {arm,hand}=wavingArm(paint)
  const step=legPair(figure,'Boot',[.2,.208,.091],[.177,.138,.216],navy,.225)
  body.add(head,arm)
  figure.add(body)
  root.add(stand,figure)
  root.traverse(part=>{part.userData.bot=i})
  const gait=new Stride()

  // A short, finite hello, layered on top of a possible walk to a work site.
  // The helmet, visor and tool never drift apart. t is seconds since the wave began.
  function pose(t=0, turn=0) {
    const {swing,lift,weight}=gait
    const wave=smoothstep(t,0,.38)*(1-smoothstep(t,1.42,1.88))
    const beat=Math.sin((t-.38)*13)
    const blink=1-smoothstep(Math.abs(t-.28),.012,.109)
    stand.visible=weight<1
    stand.scale.setScalar(Math.max(.001,1-weight))
    figure.position.y=-.07*weight
    figure.rotation.y=turn
    step(swing,lift)
    body.position.y=.055*Math.abs(lift)+.055*wave
    body.rotation.z=.048*swing-.055*wave
    // Extend the elbow, not the glove, to lift the palm beside the visor.
    arm.position.x=-.35-.04*wave
    arm.rotation.set(-.59+.23*wave-.5*swing*(1-wave),0,-.43-1.55*wave,'ZXY')
    hand.position.y=-.31-.07*wave
    hand.rotation.set(-1.17+.95*wave,0,(-.65+.5*beat)*wave,'ZXY')
    head.rotation.z=(.16+.04*beat)*wave-.042*swing
    head.rotation.x=.11*Math.sin(7*t)*wave-.07*Math.abs(lift)
    eyes.scale.y=1-.93*blink
    smile.scale.y=1+wave*(.5+.28*beat)
  }
  pose()
  return Object.assign(root,{gait,pose})
}