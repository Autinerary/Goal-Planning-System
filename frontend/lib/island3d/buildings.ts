/**
 * What stands on the islands. From the team's Hurtle 3D prototype (public/preview/hurtle-3d.html): the observatory,
 * the building plot, the hall (library), the garden, the foundation, the lighthouse, the hare and the reading buddy.
 * Drawn the same way for this plan of any length: the cottage, the windmill and the gazebo (more things a finished
 * step can build), and the agents' props on the home island.
 */
import { Kit, TAU } from './kit'
import { bush, flag, flowers, post, tree } from './scenery'
import type { BuildKind, PropKind } from '../island/world'

const bronze = '#d58937'
const brass = '#ffbe42'
const milk = '#fff1ce'
const blue = '#285078'
const timber = '#8a4f33'

function windowArch(k: Kit, x: number, y: number, z: number, w: number, h: number, paint: string) {
  k.box(x, y + (h - w / 2) / 2, z, w, h - w / 2, 0.056, paint)
  k.beam([x, y + h - w / 2, z - 0.03], [x, y + h - w / 2, z + 0.03], w / 2, paint, w / 2, 16)
}
function arch(k: Kit, x: number, y: number, z: number, w: number, h: number, glass = '#60c0d6') {
  windowArch(k, x, y, z, w + 0.14, h + 0.1, '#fff7dd')
  windowArch(k, x, y + 0.048, z + 0.037, w, h - 0.058, glass)
  k.box(x, y + 0.52 * h, z + 0.084, w, 0.04, 0.04, milk)
  k.box(x, y + 0.49 * h, z + 0.083, 0.04, h - 0.085, 0.04, milk)
  k.box(x, y, z + 0.04, w + 0.23, 0.09, 0.2, '#fff4d2')
}
function stairs(k: Kit, width: number, z: number, n = 3) {
  for (let i = 0; i < n; i++) {
    const h = 0.12 * (n - i)
    k.box(0, h / 2, z + i * 0.17, width + i * 0.12, h, 0.29, i % 2 ? '#f9d996' : milk)
  }
}

/** The observatory: the Explorer's lookout on the home island. Stepped telescope house, copper shutter, brass rims. */
export function observatory(k: Kit) {
  k.drum(0, 0.14, 0, 2.04, 2.12, 0.28, '#ba8157', 24)
  k.drum(0, 0.32, 0, 2.02, 2.12, 0.16, milk, 24)
  k.drum(0, 1.36, 0, 1.67, 1.7, 1.94, '#ffd78d', 32)
  k.drum(0, 0.59, 0, 1.77, 1.77, 0.35, '#c5714e', 32)
  k.drum(0, 0.79, 0, 1.79, 1.79, 0.1, '#ffebad', 32)
  for (let i = 1; i < 12; i++) {
    k.at(0, 0, 0, (i * TAU) / 12, 1, (b) => {
      arch(b, 0, 1.03, 1.674, 0.386, 0.873, '#3a87ac')
      b.box(0.42, 1.53, 1.64, 0.11, 1.51, 0.14, milk)
    })
  }
  windowArch(k, 0, 0.36, 1.691, 0.96, 1.6, blue)
  windowArch(k, 0, 0.39, 1.733, 0.72, 1.38, '#ad5e3e')
  k.rock(0.22, 0.97, 1.805, 0.066, 0.066, 0.06, brass)
  k.drum(0, 2.29, 0, 1.91, 1.77, 0.21, blue, 32)
  k.drum(0, 2.455, 0, 1.88, 1.93, 0.13, brass, 32)
  k.drum(0, 2.6, 0, 1.76, 1.87, 0.18, '#165467', 32)
  k.ball(0, 2.56, 0, 1.73, 1.71, 1.73, '#2888a7')
  for (let angle = 0; angle < TAU - 0.1; angle += TAU / 8) {
    k.at(0, 2.56, 0, angle, 1, (b) => {
      const section = (i: number): [number, number, number] => [0, 1.74 * Math.sin((i * Math.PI) / 16), 1.74 * Math.cos((i * Math.PI) / 16)]
      for (let j = 0; j < 8; j++) b.beam(section(j), section(j + 1), 0.043, '#174666')
    })
  }
  k.ring(0, 2.66, 0, 1.765, 0.072, '#ffc453')
  k.drum(0, 4.26, 0, 0.24, 0.44, 0.22, bronze)
  flag(k, 0, 4.33, 0, 1.28, '#ff5e3e', -1)
  k.at(0, 3.1, 0, 1.02, 1, (b) => {
    const p = (d: number): [number, number, number] => [0, d * 0.4, d]
    b.beam(p(0.73), p(2.44), 0.535, blue)
    b.beam(p(1.77), p(3.04), 0.372, '#e38d3e', 0.476, 18)
    b.beam(p(1.75), p(1.93), 0.59, brass, 0.59, 20)
    b.beam(p(2.83), p(3.19), 0.57, '#214775', 0.57, 20)
    b.beam(p(3.15), p(3.24), 0.58, brass, 0.58, 20)
    b.beam(p(3.23), p(3.27), 0.445, '#66f3eb', 0.445, 20)
  })
  stairs(k, 1.1, 1.79)
}

/** The paved round plot every site stands on. */
function plot(k: Kit) {
  k.drum(0, 0.075, 0, 2.22, 2.31, 0.15, '#a97651', 26)
  k.drum(0, 0.17, 0, 2.18, 2.25, 0.08, '#ffdc93', 26)
  for (let i = 0; i < 26; i++) {
    const a = (i * TAU) / 26
    k.box(1.994 * Math.sin(a), 0.233, 1.994 * Math.cos(a), 0.455, 0.09, 0.375, i % 2 ? '#fff3bc' : '#ffecb5', a)
  }
}

/** A step not done yet: the plot with its sign and a flag (the prototype's "site"). */
export function site(k: Kit) {
  plot(k)
  k.drum(0, 0.22, 0, 1.77, 1.82, 0.057, '#a2cf64', 26)
  for (let i = 0; i < 9; i++) {
    const a = (i * TAU) / 9
    k.box(1.38 * Math.sin(a), 0.264, 1.38 * Math.cos(a), 0.46, 0.042, 0.14, '#fff9d2', a)
  }
  for (const side of [-0.59, 0.59]) k.box(side, 1.03, 0, 0.132, 1.88, 0.155, timber)
  k.box(0, 1.37, 0, 1.97, 1.093, 0.19, '#a15a36')
  k.box(0, 1.37, 0.11, 1.76, 0.86, 0.101, '#ffedac')
  k.box(0, 1.99, 0, 2.14, 0.17, 0.43, '#e47941')
  k.box(0, 1.394, 0.19, 0.97, 0.58, 0.045, blue)
  for (const s of [-1, 1]) k.box(s * 0.218, 1.44, 0.233, 0.367, 0.452, 0.07, '#fff9da', s * 0.095, s * 0.135)
  flowers(k, -0.69, 0.26, 0.5, 1.48, '#ff937f')
  flowers(k, 0.3, 0.26, 0.748, 0.94, '#ffbf45')
  bush(k, 0.84, 0.228, -0.22, 0.42)
  flag(k, -0.64, 1.95, 0, 1.22, '#f86c38')
}

/** The step you're on: its site, with a ring of light round the plot. */
export function currentSite(k: Kit) {
  site(k)
  k.ring(0, 0.3, 0, 2.38, 0.085, '#ffd34d')
  k.ring(0, 0.31, 0, 2.62, 0.04, '#fff3b0')
}

/** A step that waits for the area before it: a plain foundation and a flag (the prototype's). */
export function foundation(k: Kit) {
  k.drum(0, 0.114, 0, 1.37, 1.54, 0.228, '#968173', 18)
  k.drum(0, 0.29, 0, 1.23, 1.43, 0.17, milk, 18)
  k.drum(0, 0.415, 0, 0.95, 0.99, 0.14, '#c9956b')
  flag(k, -0.26, 0.49, -0.13, 1.96, '#f76441')
  k.rock(0.27, 0.59, 0.29, 0.42, 0.35, 0.34, '#a18d81')
  flowers(k, -1.14, 0.1, 0.84, 1.32)
  post(k, 0.865, 0.34, 0.333)
}

function hall(k: Kit) {
  plot(k)
  k.box(0, 0.42, 0, 3.26, 0.41, 2.52, '#bd7654')
  k.box(0, 1.43, 0, 3.01, 1.96, 2.21, '#fbc16d')
  k.box(0, 0.7, 0, 3.1, 0.16, 2.3, '#fff0bd')
  for (const s of [-1, 1]) {
    for (const dx of [0.57, 1.46]) {
      k.drum(s * dx, 1.45, 1.23, 0.102, 0.135, 1.98, milk, 12)
      k.box(s * dx, 2.31, 1.23, 0.31, 0.155, 0.33, milk)
      k.box(s * dx, 0.61, 1.23, 0.33, 0.21, 0.33, milk)
    }
    arch(k, s, 1.03, 1.115, 0.42, 0.964, '#4285a3')
    k.at(0, 0, 0, (s * Math.PI) / 2, 1, (b) => {
      arch(b, 0.48, 1, 1.51, 0.47, 1.1)
      arch(b, -0.48, 1, 1.51, 0.47, 1.1)
    })
    bush(k, s * 1.5, 0.2, 1.31, 0.436)
    flowers(k, s * 1.4, 0.24, 1.62, 1.24, '#fe7653')
  }
  windowArch(k, 0, 0.452, 1.14, 0.837, 1.64, '#4a4e61')
  windowArch(k, 0, 0.468, 1.196, 0.62, 1.46, '#ab5633')
  k.rock(0.218, 1.089, 1.27, 0.061, 0.07, 0.07, brass)
  k.box(0, 2.424, 0.12, 3.56, 0.172, 2.876, milk)
  for (const s of [-1, 1]) {
    k.tri([-1.7, 2.48, s * 1.387], [1.7, 2.48, s * 1.387], [0, 3.59, s * 1.387], '#f28f4c')
    k.box(s * 0.914, 3.03, 0, 2.224, 0.155, 3.164, '#dd4d32', 0, -s * 0.578)
    k.box(s * 0.914, 3.03, 1.589, 2.26, 0.16, 0.09, '#fff5c8', 0, -s * 0.578)
    for (let i = 0; i < 9; i++) k.box(s * 0.914, 3.121, i * 0.36 - 1.42, 2.226, 0.072, 0.092, '#ff8957', 0, -s * 0.578)
    k.box(s * 0.174, 2.92, 1.48, 0.345, 0.43, 0.114, milk, s * 0.145, s * 0.09)
  }
  k.beam([0, 3.7, -1.63], [0, 3.7, 1.63], 0.1, '#be3b2b')
  k.box(-1.01, 3.37, -0.76, 0.39, 1, 0.39, '#d57952')
  k.box(-1.01, 3.88, -0.76, 0.5, 0.19, 0.5, milk)
  stairs(k, 1.06, 1.41, 4)
}

function garden(k: Kit) {
  plot(k)
  k.drum(0, 0.23, 0, 1.84, 1.85, 0.093, '#77b643', 28)
  for (const side of [-1, 1]) {
    tree(k, side * 1.17, 0.25, -0.71, side > 0 ? 1.25 : 0.89, true)
    k.box(side * 0.83, 1.18, 0.66, 0.11, 1.9, 0.14, milk)
    bush(k, side * 1.3, 0.25, 0.44, 0.65)
    flowers(k, side * 1.27, 0.27, 1, 1.61, '#ff776c')
    flowers(k, side * 0.83, 0.27, 1.49, 1.02, '#fff287')
  }
  k.ring(0, 2.083, 0.665, 0.83, 0.09, '#fff4c6', true)
  for (let i = 0; i < 11; i++) {
    const a = i * 0.316
    k.rock(0.824 * Math.cos(a), 2.07 + 0.826 * Math.sin(a), 0.674, 0.192, 0.19, 0.189, i % 2 ? '#60a344' : '#318957', a)
    k.rock(0.824 * Math.cos(a), 2.15 + 0.826 * Math.sin(a), 0.812, 0.11, 0.118, 0.112, i % 2 ? '#ffad80' : '#fff8df', a)
  }
  for (let i = 0; i < 5; i++) k.rock(Math.sin(i * 4) * 0.13, 0.3, 0.2 + i * 0.354, 0.34, 0.13, 0.225, '#ffe2a9', 1.25)
  k.box(0, 0.72, -0.83, 1.51, 0.14, 0.5, timber)
  k.box(0, 0.985, -1.02, 1.51, 0.343, 0.137, '#bd6e33')
  for (const side of [-1, 1]) k.box(0.48 * side, 0.548, -0.83, 0.12, 0.495, 0.38, bronze)
}

export function lighthouse(k: Kit, colour: string) {
  k.drum(0, 0.18, 0, 1.32, 1.53, 0.36, '#a5826c', 20)
  k.drum(0, 0.39, 0, 1.34, 1.42, 0.15, milk, 20)
  for (let j = 0; j < 5; j++) k.drum(0, 0.848 + j * 0.77, 0, 1.04 - j * 0.108, 1.148 - j * 0.108, 0.77, j % 2 ? colour : '#fff7dc', 20)
  windowArch(k, 0, 0.48, 1.092, 0.56, 1.144, blue)
  k.rock(0.152, 0.99, 1.17, 0.062, 0.062, 0.064, '#ffd66c')
  k.ring(0, 2.45, 0.873, 0.21, 0.072, brass, true)
  k.beam([0, 2.45, 0.8], [0, 2.45, 0.911], 0.2, blue)
  k.drum(0, 4.37, 0, 1.11, 0.831, 0.24, blue, 20)
  k.drum(0, 4.54, 0, 1.13, 1.16, 0.138, '#fac474', 20)
  k.drum(0, 5.086, 0, 0.612, 0.612, 0.973, '#ffe36c', 12)
  k.ball(0, 5.05, 0, 0.493, 0.5, 0.5, '#fff3ad')
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12
    if (i % 2) k.drum(0.66 * Math.cos(a), 5.108, 0.66 * Math.sin(a), 0.063, 0.063, 1.04, blue, 7)
    k.drum(1.044 * Math.cos(a), 4.813, 1.044 * Math.sin(a), 0.03, 0.034, 0.46, blue, 6)
  }
  k.ring(0, 5, 0, 1.046, 0.04, blue)
  k.drum(0, 5.64, 0, 0.902, 0.907, 0.139, blue)
  k.drum(0, 6.012, 0, 0.146, 0.942, 0.66, colour)
  k.drum(0, 6.477, 0, 0.043, 0.061, 0.39, blue)
  k.ball(0, 6.69, 0, 0.135, 0.135, 0.135, brass)
  stairs(k, 1, 0.99, 4)
  flowers(k, -1.22, 0.08, 0.72, 1.32, '#ff7866')
  flowers(k, 1.23, 0.09, 0.78, 1.32)
}

function cottage(k: Kit) {
  plot(k)
  k.box(0, 0.4, 0, 2.5, 0.34, 2.0, '#bd7654')
  k.box(0, 1.2, 0, 2.3, 1.3, 1.8, '#ffd78d')
  k.box(0, 0.62, 0, 2.38, 0.12, 1.88, '#fff0bd')
  windowArch(k, 0, 0.56, 0.92, 0.62, 1.05, '#4a4e61')
  windowArch(k, 0, 0.58, 0.96, 0.46, 0.92, '#ab5633')
  for (const s of [-1, 1]) {
    arch(k, s * 0.72, 1.0, 0.9, 0.36, 0.52, '#4285a3')
    k.box(0, 2.18, s * 0.52, 2.62, 0.14, 1.3, '#dd4d32', 0, 0, s * 0.62)
    for (let i = 0; i < 6; i++) k.box(i * 0.44 - 1.1, 2.24, s * 0.52, 0.06, 0.08, 1.28, '#ff8957', 0, 0, s * 0.62)
    k.tri([s * 1.15, 1.85, -0.92], [s * 1.15, 1.85, 0.92], [s * 1.15, 2.62, 0], '#f28f4c')
    bush(k, s * 1.3, 0.22, 1.05, 0.4)
  }
  k.beam([-1.32, 2.6, 0], [1.32, 2.6, 0], 0.08, '#be3b2b')
  k.box(0.68, 2.62, -0.42, 0.28, 0.62, 0.28, '#d57952')
  k.box(0.68, 2.96, -0.42, 0.37, 0.1, 0.37, milk)
  flowers(k, -0.55, 0.25, 1.35, 1.1, '#ff7866')
  flowers(k, 0.55, 0.25, 1.35, 1.1, '#fff287')
  stairs(k, 0.8, 1.02, 2)
}

function windmill(k: Kit) {
  plot(k)
  k.drum(0, 1.35, 0, 0.72, 1.06, 2.5, '#fff7dc', 12)
  k.drum(0, 0.24, 0, 1.12, 1.16, 0.18, '#bd7654', 12)
  for (let j = 0; j < 3; j++) k.drum(0, 0.75 + j * 0.78, 0, 0.98 - j * 0.12, 1.0 - j * 0.12, 0.07, '#e8b454', 12)
  k.drum(0, 2.92, 0, 0.05, 0.92, 0.82, '#dd4d32', 12)
  k.ball(0, 3.35, 0, 0.1, 0.1, 0.1, brass)
  windowArch(k, 0, 0.32, 0.99, 0.5, 0.86, '#ab5633')
  arch(k, 0, 1.6, 0.84, 0.28, 0.42, '#4285a3')
  const hub: [number, number, number] = [0, 2.35, 0.98]
  k.ball(hub[0], hub[1], hub[2], 0.17, 0.17, 0.17, brass)
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 + 0.42
    k.beam(hub, [Math.cos(a) * 1.75, hub[1] + Math.sin(a) * 1.75, 1.03], 0.05, timber)
    k.box(Math.cos(a) * 1.08, hub[1] + Math.sin(a) * 1.08, 1.07, 1.18, 0.4, 0.04, '#fff7dc', 0, a)
    k.box(Math.cos(a) * 1.08, hub[1] + Math.sin(a) * 1.08, 1.09, 1.18, 0.05, 0.05, '#f28f4c', 0, a)
  }
  flowers(k, -1.25, 0.25, 0.7, 1.2, '#ff7866')
  bush(k, 1.25, 0.22, 0.55, 0.45)
}

function gazebo(k: Kit) {
  plot(k)
  k.drum(0, 0.3, 0, 1.45, 1.52, 0.16, milk, 8)
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8 + TAU / 16
    k.drum(Math.cos(a) * 1.18, 1.06, Math.sin(a) * 1.18, 0.07, 0.085, 1.42, '#fff7dc', 8)
  }
  k.drum(0, 1.82, 0, 1.46, 1.46, 0.13, '#fac474', 8)
  k.drum(0, 1.92, 0, 1.5, 1.5, 0.07, milk, 8)
  k.drum(0, 2.34, 0, 0.1, 1.68, 0.78, '#2969a0', 8)
  k.drum(0, 2.78, 0, 0.05, 0.08, 0.2, blue, 8)
  k.ball(0, 2.93, 0, 0.13, 0.13, 0.13, brass)
  k.box(0, 0.6, -0.55, 1.3, 0.09, 0.36, timber)
  k.box(0, 0.86, -0.72, 1.3, 0.3, 0.06, '#bd6e33')
  for (const s of [-1, 1]) {
    k.box(s * 0.55, 0.45, -0.55, 0.08, 0.3, 0.3, bronze)
    flowers(k, s * 1.55, 0.25, 0.9, 1.2, s > 0 ? '#ff776c' : '#fff287')
    bush(k, s * 1.6, 0.22, -0.4, 0.42)
  }
}

/** What a finished step builds. Two lighthouse colours, as the prototype had. */
export function built(k: Kit, kind: BuildKind, variant: number) {
  switch (kind) {
    case 'hall': return hall(k)
    case 'garden': return garden(k)
    case 'lighthouse':
      plot(k)
      return k.at(0, 0.24, 0, 0, 0.78, (b) => lighthouse(b, variant % 2 ? '#2969a0' : '#f04d35'))
    case 'cottage': return cottage(k)
    case 'windmill': return windmill(k)
    case 'gazebo': return gazebo(k)
  }
}

/** How tall a finished building stands, for where its number goes above it. */
export const BUILT_HEIGHT: Record<BuildKind, number> = {
  hall: 3.8, garden: 3.0, lighthouse: 5.5, cottage: 3.1, windmill: 4.2, gazebo: 3.0,
}

// ---- The agents' props on the home island ------------------------------------------------------------------------

function board(k: Kit) {
  for (const s of [-1, 1]) k.beam([s * 0.58, 0, 0.22], [s * 0.42, 1.95, 0], 0.05, timber)
  k.beam([0, 0, -0.42], [0, 1.75, -0.02], 0.045, timber)
  k.box(0, 1.33, 0.06, 1.4, 0.98, 0.06, '#196197', 0, 0, -0.12)
  k.box(0, 1.33, 0.07, 1.48, 1.06, 0.04, '#fff1ce', 0, 0, -0.12)
  for (const [y, w, x] of [[1.58, 1.0, 0], [1.38, 0.62, -0.18], [1.18, 0.84, 0.06], [0.99, 0.5, -0.22]] as const) {
    k.box(x, y, 0.11, w, 0.03, 0.02, '#b4f8f2', 0, 0, -0.12)
  }
  k.box(0, 0.8, 0.12, 1.3, 0.06, 0.16, timber)
  k.box(0.32, 0.86, 0.14, 0.22, 0.05, 0.05, '#ffbe42')
}

function stall(k: Kit) {
  k.box(0, 0.56, 0, 1.9, 0.1, 0.95, timber)
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.4, 0.4]) k.box(sx, 0.27, sz, 0.08, 0.54, 0.08, '#7b4838')
  k.box(-0.5, 0.78, 0.05, 0.5, 0.32, 0.42, '#e8b454')
  k.box(0.15, 0.74, 0.08, 0.42, 0.26, 0.36, '#62b66a')
  for (let i = 0; i < 5; i++) k.ball(0.55 + (i % 2) * 0.16, 0.7 + Math.floor(i / 2) * 0.1, -0.1 + i * 0.07, 0.09, 0.09, 0.09, i % 2 ? '#ff776c' : '#ffd34d')
  for (const sx of [-0.92, 0.92]) {
    k.beam([sx, 0, 0.45], [sx, 1.9, 0.45], 0.04, timber)
    k.beam([sx, 0, -0.45], [sx, 2.15, -0.45], 0.04, timber)
  }
  for (let j = 0; j < 6; j++) k.box(-0.78 + j * 0.31, 2.05, 0.0, 0.31, 0.05, 1.12, j % 2 ? '#fff7dc' : '#62b66a', 0, 0, -0.24)
  for (let j = 0; j < 6; j++) k.box(-0.78 + j * 0.31, 1.84, 0.58, 0.31, 0.2, 0.04, j % 2 ? '#fff7dc' : '#62b66a')
}

function clock(k: Kit) {
  k.drum(0, 0.07, 0, 0.38, 0.45, 0.14, '#a5826c', 12)
  k.drum(0, 1.12, 0, 0.09, 0.12, 2.1, '#26455a', 10)
  k.drum(0, 2.2, 0, 0.2, 0.16, 0.12, brass, 10)
  k.beam([0, 2.48, -0.12], [0, 2.48, 0.12], 0.44, brass, 0.44, 24)
  k.beam([0, 2.48, 0.12], [0, 2.48, 0.15], 0.36, '#fff6cb', 0.36, 24)
  k.box(0, 2.56, 0.17, 0.045, 0.18, 0.02, '#1b5576')
  k.box(0.07, 2.48, 0.17, 0.15, 0.04, 0.02, '#1b5576')
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12
    k.box(Math.cos(a) * 0.29, 2.48 + Math.sin(a) * 0.29, 0.165, 0.03, 0.03, 0.02, '#1b5576')
  }
  k.ball(0, 2.97, 0, 0.11, 0.11, 0.11, brass)
}

function bench(k: Kit) {
  k.box(0, 0.47, 0, 1.5, 0.08, 0.46, timber)
  k.box(0, 0.82, -0.22, 1.5, 0.36, 0.06, '#bd6e33')
  for (const s of [-1, 1]) {
    k.box(s * 0.62, 0.23, 0.12, 0.08, 0.46, 0.08, '#7b4838')
    k.box(s * 0.62, 0.5, -0.2, 0.08, 1.0, 0.08, '#7b4838')
  }
  k.box(-0.3, 0.53, 0.05, 0.32, 0.04, 0.24, '#70458b')
  k.box(-0.3, 0.555, 0.05, 0.26, 0.012, 0.19, '#fff3d3')
  // A small pond beside it, for thinking.
  k.drum(1.55, 0.03, 0.35, 0.82, 0.86, 0.06, '#5edcea', 22)
  for (let i = 0; i < 9; i++) {
    const a = (i * TAU) / 9
    k.rock(1.55 + Math.cos(a) * 0.9, 0.06, 0.35 + Math.sin(a) * 0.8, 0.16, 0.09, 0.13, i % 2 ? '#d4c7b8' : '#bfb2a4', a)
  }
  k.drum(1.4, 0.07, 0.28, 0.17, 0.17, 0.02, '#4caf50', 10)
  k.drum(1.75, 0.07, 0.5, 0.13, 0.13, 0.02, '#66bb6a', 10)
  flowers(k, 1.72, 0.07, 0.47, 0.5, '#ffc1e0')
}

function workbench(k: Kit) {
  k.box(0, 0.78, 0, 1.65, 0.11, 0.8, '#a15a36')
  for (const sx of [-0.72, 0.72]) for (const sz of [-0.32, 0.32]) k.box(sx, 0.38, sz, 0.09, 0.76, 0.09, '#7b4838')
  k.box(0, 0.32, 0, 1.4, 0.05, 0.6, '#8e5338')
  k.ring(0.42, 1.02, 0.05, 0.2, 0.05, '#89bfd2', true)
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8
    k.box(0.42 + Math.cos(a) * 0.24, 1.02 + Math.sin(a) * 0.24, 0.05, 0.06, 0.06, 0.05, '#acd6df', 0, a)
  }
  k.box(-0.45, 0.95, 0.05, 0.5, 0.22, 0.3, '#f17154')
  k.box(-0.45, 1.08, 0.05, 0.3, 0.04, 0.05, '#1b4052')
  k.beam([0.05, 0.85, 0.22], [-0.2, 0.85, -0.18], 0.035, '#89bfd2')
  k.box(0.75, 0.95, -0.2, 0.06, 0.25, 0.25, '#26455a')
}

export function prop(k: Kit, kind: PropKind) {
  switch (kind) {
    case 'observatory': return k.at(0, 0, 0, 0, 0.62, observatory)
    case 'board': return board(k)
    case 'stall': return stall(k)
    case 'clock': return clock(k)
    case 'bench': return bench(k)
    case 'workbench': return workbench(k)
  }
}

/** How much room each prop takes, so nobody walks through it. */
export const PROP_RADIUS: Record<PropKind, number> = {
  observatory: 1.45, board: 0.75, stall: 1.05, clock: 0.45, bench: 0.85, workbench: 0.95,
}

// ---- People ------------------------------------------------------------------------------------------------------

/** You: the hare, from the prototype. */
export function hare() {
  const k = new Kit()
  const cream = '#fffae6'
  const rose = '#fe9e86'
  const dark = '#392937'
  const pumpkin = '#f46627'
  k.ball(0, 0.563, 0, 0.41, 0.494, 0.333, cream)
  k.ball(0, 1.2, 0, 0.538, 0.484, 0.484, cream)
  k.ball(0, 0.397, -0.43, 0.179, 0.183, 0.172, cream)
  k.box(0, 0.607, -0.345, 0.632, 0.642, 0.333, '#b46834')
  k.box(0, 0.788, -0.451, 0.668, 0.281, 0.183, '#d2904b')
  k.box(0, 0.679, -0.564, 0.116, 0.144, 0.041, brass)
  for (const s of [-1, 1]) {
    k.ball(s * 0.216, 0.145, 0.137, 0.18, 0.158, 0.267, milk)
    k.ball(s * 0.384, 0.569, 0.08, 0.131, 0.234, 0.145, cream, 0.301 * s)
    k.ball(s * 0.241, 1.91, -0.052, 0.147, 0.547, 0.133, cream, -0.172 * s, -0.086)
    k.ball(s * 0.252, 1.965, 0.045, 0.089, 0.388, 0.052, rose, -0.172 * s, -0.086)
    k.ball(s * 0.329, 1.102, 0.369, 0.076, 0.044, 0.021, rose)
    k.ball(s * 0.105, 1.082, 0.453, 0.136, 0.106, 0.069, '#fff7db')
  }
  k.ball(0, 1.148, 0.529, 0.056, 0.042, 0.034, '#713d39')
  k.ring(0, 0.86, 0, 0.401, 0.095, pumpkin)
  k.ball(-0.35, 0.831, 0.234, 0.141, 0.145, 0.123, '#eb4c23')
  k.box(-0.481, 0.69, 0.154, 0.18, 0.457, 0.104, pumpkin, -0.14, -0.56, 0.42)
  const body = k.bake('You, the hare', { cast: false })
  const face = new Kit()
  for (const s of [-1, 1]) {
    face.ball(s * 0.214, 1.25, 0.445, 0.062, 0.087, 0.034, dark)
    face.ball(s * 0.214 - 0.012, 1.272, 0.479, 0.019, 0.021, 0.008, '#ffffff')
  }
  body.add(face.bake('Eyes', { cast: false }))
  body.scale.setScalar(0.87)
  return body
}
