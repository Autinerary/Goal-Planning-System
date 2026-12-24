/**
 * Small coloured solids, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html). Batch by moving part,
 * not by polygon or colour: a whole grove, or one of the interchangeable buildings, takes a single draw call.
 */
import * as THREE from 'three'
import { puffGeometry } from '../island/clouds.js'

export type P3 = [number, number, number]

export const TAU = Math.PI * 2
export const clamp = THREE.MathUtils.clamp
export const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** The prototype's seeded random numbers. */
export function dice(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const forms = new Map<string, THREE.BufferGeometry>()
function form(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
  if (!forms.has(key)) {
    const geo = factory()
    forms.set(key, geo.index ? geo.toNonIndexed() : geo)
  }
  return forms.get(key) as THREE.BufferGeometry
}
const cube = () => form('box', () => new THREE.BoxGeometry())
const pebble = () => form('rock', () => new THREE.DodecahedronGeometry(1, 0))
const sphere = () => form('round', () => new THREE.SphereGeometry(1, 16, 12))
const UP = vec(0, 1, 0)
const rotation = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))
const transform = (x: number, y: number, z: number, q: THREE.Quaternion, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(vec(x, y, z), q, vec(sx, sy, sz))
const cylinder = (ratio: number, n: number) => form(`tube/${ratio}/${n}`, () => new THREE.CylinderGeometry(ratio, 1, 1, n))

interface Part { geometry: THREE.BufferGeometry; paint: THREE.Color; matrix: THREE.Matrix4 }

export class Kit {
  parts: Part[] = []
  frame = new THREE.Matrix4()

  at(x: number, y: number, z: number, yaw: number, size: number, build: (k: Kit) => void) {
    const prev = this.frame
    this.frame = prev.clone().multiply(transform(x, y, z, rotation(0, yaw), size, size, size))
    build(this)
    this.frame = prev
  }
  solid(geometry: THREE.BufferGeometry, paint: string, matrix: THREE.Matrix4) {
    this.parts.push({ geometry, paint: new THREE.Color(paint), matrix: this.frame.clone().multiply(matrix) })
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: string, yaw = 0, roll = 0, tip = 0) {
    this.solid(cube(), col, transform(x, y, z, rotation(tip, yaw, roll), w, h, d))
  }
  rock(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: string, yaw = 0, roll = 0) {
    this.solid(pebble(), col, transform(x, y, z, rotation(0, yaw, roll), rx, ry, rz))
  }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: string, roll = 0, tip = 0) {
    this.solid(sphere(), col, transform(x, y, z, rotation(tip, 0, roll), rx, ry, rz))
  }
  puff(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: string, yaw = 0) {
    this.solid(form('puff', puffGeometry), col, transform(x, y, z, rotation(0, yaw), rx, ry, rz))
  }
  drum(x: number, y: number, z: number, top: number, bottom: number, height: number, col: string, n = 16, yaw = 0) {
    this.solid(cylinder(top / bottom, n), col, transform(x, y, z, rotation(0, yaw), bottom, height, bottom))
  }
  beam(a: P3, b: P3, r: number, col: string, endRadius = r, n = 8) {
    const from = vec(...a)
    const to = vec(...b)
    const axis = to.clone().sub(from)
    const length = axis.length()
    if (length < 0.00001) return
    const mid = from.lerp(to, 0.5)
    const q = new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize())
    this.solid(cylinder(endRadius / r, n), col, transform(mid.x, mid.y, mid.z, q, r, length, r))
  }
  ring(x: number, y: number, z: number, r: number, tube: number, col: string, vertical = false) {
    const geo = form(`ring/${tube / r}`, () => new THREE.TorusGeometry(1, tube / r, 6, 40))
    this.solid(geo, col, transform(x, y, z, rotation(vertical ? 0 : Math.PI / 2), r, r, r))
  }
  faces(points: P3[], col: string) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3))
    geo.computeVertexNormals()
    this.solid(geo, col, new THREE.Matrix4())
  }
  tri(a: P3, b: P3, c: P3, col: string) { this.faces([a, b, c], col) }
  quad(a: P3, b: P3, c: P3, d: P3, col: string) { this.faces([a, b, c, a, c, d], col) }

  bake(name: string, { cast = true, receive = true, unlit = false } = {}) {
    const size = this.parts.reduce((n, part) => n + part.geometry.attributes.position.count * 3, 0)
    const positions = new Float32Array(size)
    const normals = new Float32Array(size)
    const colours = new Float32Array(size)
    let offset = 0
    const point = vec(0, 0, 0)
    const normal = new THREE.Matrix3()
    const tint = new THREE.Color()
    for (const { geometry, paint, matrix } of this.parts) {
      const attrs = geometry.attributes
      normal.getNormalMatrix(matrix)
      for (let i = 0; i < attrs.position.count; i++) {
        point.fromBufferAttribute(attrs.position as THREE.BufferAttribute, i).applyMatrix4(matrix).toArray(positions, offset)
        point.fromBufferAttribute(attrs.normal as THREE.BufferAttribute, i).applyNormalMatrix(normal).toArray(normals, offset)
        if (attrs.color) tint.fromBufferAttribute(attrs.color as THREE.BufferAttribute, i).multiply(paint).toArray(colours, offset)
        else paint.toArray(colours, offset)
        offset += 3
      }
    }
    // A geometry made for one face (faces()) is not shared: let it go once baked.
    for (const part of this.parts) if (!Array.from(forms.values()).includes(part.geometry)) part.geometry.dispose()
    this.parts.length = 0
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    geometry.computeBoundingSphere()
    const Material = unlit ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial
    const model = new THREE.Mesh(geometry, new Material({ vertexColors: true, side: THREE.DoubleSide }))
    model.name = name
    model.castShadow = cast
    model.receiveShadow = receive
    return model
  }
}
