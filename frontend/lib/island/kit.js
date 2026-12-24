// Island solids. Batch by moving part, not by polygon or colour: a whole
// grove, or one of the interchangeable buildings, takes a single draw call.
import * as T from 'three'
import {puffGeometry} from './clouds.js'

export const TAU = Math.PI * 2
export const clamp = T.MathUtils.clamp
export const vec = (x,y,z) => new T.Vector3(x,y,z)
export function dice(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const forms = new Map()
function form(key, factory) {
  if (!forms.has(key)) {
    const geo = factory()
    forms.set(key, geo.index ? geo.toNonIndexed() : geo)
  }
  return forms.get(key)
}
const cube = form('box', () => new T.BoxGeometry())
const pebble = form('rock', () => new T.DodecahedronGeometry(1,0))
const sphere = form('round', () => new T.SphereGeometry(1,16,12))
const up = vec(0,1,0)
const rotation = (x=0,y=0,z=0) => new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
const transform = (x,y,z,q,sx,sy,sz) => new T.Matrix4().compose(vec(x,y,z),q,vec(sx,sy,sz))
const cylinder = (ratio,n) => form(`tube/${ratio}/${n}`, () => new T.CylinderGeometry(ratio,1,1,n))

export class Kit {
  parts = []
  frame = new T.Matrix4()
  at(x,y,z,yaw,size,build) {
    const prev = this.frame
    this.frame = prev.clone().multiply(transform(x,y,z,rotation(0,yaw),size,size,size))
    build(this)
    this.frame = prev
  }
  solid(geometry,paint,matrix) {
    this.parts.push({geometry,paint:new T.Color(paint),matrix:this.frame.clone().multiply(matrix)})
  }
  box(x,y,z,w,h,d,col,yaw=0,roll=0,tip=0) {
    this.solid(cube,col,transform(x,y,z,rotation(tip,yaw,roll),w,h,d))
  }
  rock(x,y,z,rx,ry,rz,col,yaw=0,roll=0) {
    this.solid(pebble,col,transform(x,y,z,rotation(0,yaw,roll),rx,ry,rz))
  }
  ball(x,y,z,rx,ry,rz,col,roll=0,tip=0) {
    this.solid(sphere,col,transform(x,y,z,rotation(tip,0,roll),rx,ry,rz))
  }
  puff(x,y,z,rx,ry,rz,col,yaw=0) {
    this.solid(form('puff',puffGeometry),col,transform(x,y,z,rotation(0,yaw),rx,ry,rz))
  }
  drum(x,y,z,top,bottom,height,col,n=16,yaw=0) {
    this.solid(cylinder(top/bottom,n),col,transform(x,y,z,rotation(0,yaw),bottom,height,bottom))
  }
  beam(a,b,r,col,endRadius=r,n=8) {
    const from = vec(...a), to = vec(...b), axis = to.clone().sub(from)
    const length = axis.length()
    if (length < .00001) return
    const mid = from.lerp(to,.5)
    const q = new T.Quaternion().setFromUnitVectors(up,axis.normalize())
    this.solid(cylinder(endRadius/r,n),col,transform(mid.x,mid.y,mid.z,q,r,length,r))
  }
  ring(x,y,z,r,tube,col,vertical=false) {
    const geo = form(`ring/${tube/r}`, () => new T.TorusGeometry(1,tube/r,6,40))
    this.solid(geo,col,transform(x,y,z,rotation(vertical ? 0 : Math.PI/2),r,r,r))
  }
  faces(points,col) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3))
    geo.computeVertexNormals()
    this.solid(geo,col,new T.Matrix4())
  }
  tri(a,b,c,col) { this.faces([a,b,c],col) }
  quad(a,b,c,d,col) { this.faces([a,b,c,a,c,d],col) }
  bake(name,{cast=true,receive=true,unlit=false}={}) {
    const size = this.parts.reduce((n,part)=>n+part.geometry.attributes.position.count*3,0)
    const positions = new Float32Array(size), normals = new Float32Array(size), colours = new Float32Array(size)
    let offset = 0
    const point = vec(0,0,0), normal = new T.Matrix3(), tint = new T.Color()
    for (const {geometry,paint,matrix} of this.parts) {
      const attrs = geometry.attributes
      normal.getNormalMatrix(matrix)
      for (let i=0;i<attrs.position.count;i++) {
        point.fromBufferAttribute(attrs.position,i).applyMatrix4(matrix).toArray(positions,offset)
        point.fromBufferAttribute(attrs.normal,i).applyNormalMatrix(normal).toArray(normals,offset)
        if (attrs.color) tint.fromBufferAttribute(attrs.color,i).multiply(paint).toArray(colours,offset)
        else paint.toArray(colours,offset)
        offset += 3
      }
    }
    this.parts.length = 0
    const geometry = new T.BufferGeometry()
    for (const [key,data] of [['position',positions],['normal',normals],['color',colours]]) {
      geometry.setAttribute(key,new T.BufferAttribute(data,3))
    }
    const Material = unlit ? T.MeshBasicMaterial : T.MeshLambertMaterial
    const model = new T.Mesh(geometry,new Material({vertexColors:true,side:T.DoubleSide}))
    model.name = name
    model.castShadow = cast
    model.receiveShadow = receive
    return model
  }
}