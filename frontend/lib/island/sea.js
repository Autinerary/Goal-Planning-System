import * as T from 'three'
import {Kit, dice, TAU} from './kit.js'

// Everything, including the crests in the water, is spatial. No animated
// noise, remote skybox, texture files, idle orbit or perpetual render loop.
const vertexShader = `
  varying vec3 world;
  void main() {
    vec4 p=modelMatrix*vec4(position,1.0);
    world=p.xyz;
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`
const sky = `
  varying vec3 world;
  void main(){
    vec3 v=normalize(world-cameraPosition);
    float h=max(v.y,0.);
    vec3 col=mix(vec3(.965,.979,.937), vec3(.4,.812,.985),smoothstep(-.032,.113,h));
    col=mix(col,vec3(.20,.55,.925),smoothstep(.1,.69,h));
    float sun=distance(v,normalize(vec3(-.123,.079,-1.)));
    col=mix(col,vec3(1.,.903,.623),.72*exp(-sun*5.));
    col=mix(col,vec3(1.,.995,.893),1.-smoothstep(.038,.039,sun));
    gl_FragColor=vec4(col,1.);
  }
`
const lagoon = `
  varying vec3 world;
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1093,.1019,.1217));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
  }
  float beach(vec2 p,vec2 centre,vec2 radius) {
    return (length((p-centre)/radius)-1.)*min(radius.x,radius.y);
  }
  void main() {
    vec2 p=world.xz;
    vec3 v=normalize(world-cameraPosition);
    float reach=length(world-cameraPosition);
    float ripple=noise(p*vec2(.65,3.1));
    float swell=noise(p*.36);
    float shore=min(min(beach(p,vec2(-9.8,.3),vec2(5.1,5.55)),beach(p,vec2(1.6,1.2),vec2(4.05,6.0))),
                    min(beach(p,vec2(12.45,-1.75),vec2(4.18,4.56)),beach(p,vec2(-3.75,-5.35),vec2(5.7,3.93))));
    shore+=swell*.92+ripple*.32-.5;
    float deep=smoothstep(0.,13.,shore+2.*swell);
    vec3 col=mix(vec3(.23,.829,.785),vec3(.043,.55,.793),deep);
    col=mix(col,vec3(.035,.37,.663),smoothstep(10.,60.,shore));
    col=mix(col,vec3(.58,.951,.843),.75*(1.-smoothstep(-.6,1.05,shore)));
    float crest=noise(p*vec2(1.64,12.1)+.45*swell);
    float light=max(0.,dot(v,normalize(vec3(-.123,-.102,-1.))));
    float flash=pow(light,42.);
    col+=(.05*(ripple-.5)+.078*(swell-.5))*vec3(.53,1.,1.);
    col=mix(col,vec3(.95,1.,1.),smoothstep(.81-.16*flash,1.,crest)*(.43+.50*flash)*(1.-smoothstep(36.,88.,reach)));
    col=mix(col,vec3(1.,.96,.83),.55*flash*(.4+smoothstep(.4,.78,ripple)));
    col=mix(col,vec3(.61,.846,.909),smoothstep(48.,190.,reach));
    col=mix(col,vec3(.94,.952,.884),smoothstep(138.,338.,reach));
    gl_FragColor=vec4(col,1.);
  }
`

export function ocean(scene) {
  const dome = new T.Mesh(new T.SphereGeometry(490,36,18),new T.ShaderMaterial({
    vertexShader, fragmentShader:sky, side:T.BackSide, depthWrite:false,
  }))
  dome.name = 'Daylight'
  dome.renderOrder = -10
  const sea = new T.Mesh(new T.PlaneGeometry(780,780),new T.ShaderMaterial({vertexShader,fragmentShader:lagoon}))
  sea.rotation.x = -Math.PI/2
  sea.name = 'Turquoise shallows'
  scene.add(dome,sea)
  scene.fog = new T.Fog(0xbfe7f2,47,135)
  const far = new Kit(), rng = dice(105)
  for (let n=0;n<21;n++) {
    const a = TAU*(n+rng()*.8)/21, d=66+rng()*48
    const x=d*Math.sin(a), z=d*Math.cos(a)
    const tall=1.6+rng()*5.8
    far.at(x,0,z,a,.7+rng()*.65,k=>{
      k.rock(0,-1,0,6+tall,tall,6,'#6187a2',.3,.18)
      k.rock(-5,-1,-1,6,tall*.76,5,'#62909d',.6,-.22)
      k.rock(6,-.6,-1,5,tall*.48,4,'#64a397',.2,.22)
      if(n%3!==0) {
        k.rock(0,tall*.41,-.2,6,tall*.35,5,'#62aa89',.3,.15)
        for(const offset of [-4.1,-2.7,-1,1.7,3.2]) {
          const size=1.5+1.68*rng()
          k.drum(offset,tall*.53+size*.29,0,0,size*.35,size,'#397875',7)
        }
      }
    })
  }
  scene.add(far.bake('Islands in the mist',{cast:false,receive:false}))
  const clouds = new Kit()
  for (let i=0;i<14;i++) {
    const angle=(i+rng()*.7)*TAU/14, d=60+rng()*20
    clouds.at(d*Math.sin(angle),6.9+rng()*9.5,d*Math.cos(angle),angle,.42+rng()*.88,k=>{
      k.ball(0,0,0,9.7,.59,2.54,'#d7eafa')
      k.ball(-3,.61,0,3.54,1.4+rng(),2.73,'#fffff4')
      k.ball(.81,1.4,0,3.97,1.45+rng()*2.71,2.9,'#fffdf7')
      k.ball(4.6,.53,0,3.19,1.43,2.4,'#fffdfc')
      k.ball(11.7,.18,.2,2.42,.325,.84,'#fff9f2')
    })
  }
  const haze=clouds.bake('Cloud banks',{cast:false,receive:false})
  haze.material.emissive.set('#73899a')
  scene.add(haze)
  const birds=new Kit()
  for (const [x,y,z,s] of [[-11,6.5,-9,1],[-12.2,7,-10,.78],[-10.6,7.55,-12, .63],[8,6,-15,.86],[9.6,6.5,-16,.9],[7.1,6.8,-17,.56],[-12,5,17,.6],[-13,5.5,19,.9]]) {
    birds.at(x,y,z,-.52,s,k=>{
      k.rock(0,0,0,.1,.11,.4,'#fff9e0')
      for (const side of [-1,1]) {
        k.beam([0,0,0],[side*.47,.28,-.09],.093,'#f4f6ef',.065)
        k.beam([side*.47,.28,-.09],[side*.92,.14,-.18],.066,'#4b6682',.01)
      }
    })
  }
  scene.add(birds.bake('Gulls',{cast:false,receive:false}))
}

export function sailboat(k,x,z,yaw,scale,accent) {
  k.at(x,0,z,yaw,scale,b=>{
    b.rock(0,.025,0,2.1,.055,.96,'#65ded5')
    b.rock(0,.11,0,1.62,.48,.68,'#24527a')
    b.rock(0,.32,0,1.67,.33,.72,'#fff6d9')
    b.rock(0,.46,0,1.42,.18,.57,'#bc7146')
    b.beam([-.28,.4,0],[-.28,3.66,0],.051,'#84533a')
    b.tri([-.3,3.64,0],[-.3,3.31,0],[-.95,3.49,0],accent)
    b.tri([-.36,3.19,0],[-1.37,.96,.05],[-.36,.91,0],accent)
    b.tri([-.2,3.32,0],[1.41,.82,0],[.46,1.49,.35],'#fffbd8')
    b.tri([-.2,3.32,0],[.46,1.49,.35],[-.2,.75,0],'#ffffed')
    b.tri([-.2,.75,0],[.46,1.49,.35],[1.41,.82,0],'#ffe1a0')
    b.beam([-1.65,.05,.58],[-3.4,.05,.94],.035,'#f0ffea',.015)
    b.beam([-.94,.05,-.66],[-2.7,.05,-.86],.05,'#e5ffff',.01)
  })
}