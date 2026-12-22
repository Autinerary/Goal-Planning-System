/**
 * The agents as small enamel field robots, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html). Each
 * carries the tool of its job: binoculars, a hard hat and plan, a field guide, a clock, a magnifier and notebook, a
 * spanner. Their portraits for the page are in app/races/island/RobotPortrait.tsx.
 */
import { Kit } from './kit'
import { ISLAND_AGENTS } from '../island/agents'

const navy = '#16354b'
const porcelain = '#fff3d3'
const gold = '#ffbe42'
const aqua = '#8dfff4'

export function robot(i: number) {
  const { name, paint } = ISLAND_AGENTS[i]
  const k = new Kit()
  k.drum(0, 0.035, 0, 0.54, 0.59, 0.07, navy, 24)
  k.ring(0, 0.071, 0, 0.51, 0.032, paint)
  k.ball(0, 0.6, 0, 0.408, 0.429, 0.35, paint)
  k.drum(0, 0.835, 0, 0.284, 0.333, 0.13, navy)
  k.ball(0, 1.187, 0, 0.627, 0.469, 0.484, porcelain)
  k.ball(0, 1.18, 0.241, 0.548, 0.373, 0.354, navy)
  k.beam([0.103, 1.49, -0.09], [0.182, 1.874, -0.09], 0.032, navy)
  k.ball(0.186, 1.836, -0.09, 0.101, 0.102, 0.1, paint)
  for (const s of [-1, 1]) {
    k.ball(s * 0.2, 0.178, 0.091, 0.177, 0.138, 0.216, navy)
    k.ball(s * 0.582, 1.198, 0, 0.121, 0.215, 0.191, paint)
    k.ball(s * 0.195, 1.206, 0.565, 0.071, 0.109, 0.04, aqua)
    k.beam([s * 0.35, 0.734, 0], [s * 0.447, 0.547, 0.301], 0.115, porcelain, 0.107, 10)
    k.ball(s * 0.441, 0.533, 0.333, 0.137, 0.123, 0.135, navy)
  }
  k.beam([-0.074, 1.053, 0.569], [0.074, 1.053, 0.569], 0.016, aqua)
  switch (i) {
    case 0: // binoculars
      for (const s of [-1, 1]) {
        k.beam([s * 0.16, 0.627, 0.25], [s * 0.16, 0.627, 0.628], 0.121, navy, 0.151, 12)
        k.beam([s * 0.16, 0.627, 0.631], [s * 0.16, 0.627, 0.655], 0.098, aqua)
      }
      break
    case 1: // hard hat and plan
      k.ball(0, 1.469, 0, 0.595, 0.289, 0.472, paint)
      k.ball(0, 1.475, 0.212, 0.651, 0.048, 0.535, gold)
      k.box(0, 0.573, 0.38, 0.68, 0.357, 0.082, '#196197', 0, 0.116)
      for (const v of [0.5, 0.602]) k.box(0, v, 0.436, 0.48, 0.026, 0.018, '#b4f8f2', 0, 0.116)
      break
    case 2: // field guide
      for (const s of [-1, 1]) {
        k.box(0.196 * s, 0.544, 0.395, 0.427, 0.334, 0.104, porcelain, s * 0.4, s * 0.13)
        k.box(0.196 * s, 0.545, 0.444, 0.42, 0.314, 0.041, '#246951', s * 0.4, s * 0.13)
      }
      break
    case 3: // clock face
      k.beam([0, 0.54, 0.29], [0, 0.54, 0.452], 0.237, gold, 0.237, 24)
      k.beam([0, 0.54, 0.456], [0, 0.54, 0.477], 0.188, porcelain, 0.188, 24)
      k.beam([0, 0.54, 0.489], [0, 0.684, 0.489], 0.019, navy)
      k.beam([0, 0.54, 0.489], [0.116, 0.48, 0.489], 0.019, navy)
      break
    case 4: // magnifier and notebook
      k.ring(0.195, 1.199, 0.601, 0.184, 0.032, gold, true)
      k.beam([0.329, 1.06, 0.604], [0.514, 0.783, 0.57], 0.037, gold)
      k.box(0, 0.543, 0.379, 0.49, 0.365, 0.074, '#70458b', 0, -0.136)
      k.box(0, 0.578, 0.417, 0.4, 0.21, 0.036, porcelain, 0, -0.136)
      break
    case 5: // spanner
      k.beam([0.34, 0.238, 0.472], [0.607, 0.865, 0.472], 0.058, '#89bfd2')
      for (const side of [-1, 1]) k.beam([0.6, 0.849, 0.47], [0.68 + side * 0.129, 1.019 - side * 0.051, 0.47], 0.067, '#acd6df')
      for (const v of [0.51, 0.65]) k.box(0, v, 0.333, 0.38, 0.061, 0.06, gold)
  }
  const mesh = k.bake(name)
  mesh.userData.bot = i
  return mesh
}
