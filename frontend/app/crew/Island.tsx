'use client'

import { useEffect, useRef, useState } from 'react'
import { Crosshair, Footprints, Minus, Plus } from 'lucide-react'
import type { CrewCove } from '@/lib/island/robots.js'
import { team } from '@/lib/island/team.js'
import TrailStamp from '../components/brand/TrailStamp'
import { Roster, type Crew } from './Crew'

// A featured robot belongs beside the conversation, not behind it. Work in
// CSS pixels, like the pointer controls and the camera's view offset.
function frame(canvas: HTMLCanvasElement, w: number, h: number) {
  const whole = { x: 0, y: 0, w, h }
  const panel = document.querySelector('dialog.crew-room[open]')?.getBoundingClientRect()
  if (!panel) return whole
  const rect = canvas.getBoundingClientRect()
  const nav = document.querySelector('.trail-nav')?.getBoundingClientRect().bottom ?? 0
  const y = Math.max(0, nav - rect.top)
  const height = Math.min(innerHeight, rect.bottom) - rect.top - y
  const beside = { x: 0, y, w: Math.min(w, panel.left - rect.left - 8), h: height }
  const above = { x: 0, y, w, h: Math.min(height, panel.top - rect.top - y - 8) }
  const best = beside.w * beside.h > above.w * above.h ? beside : above
  return best.w >= 90 && best.h >= 90 ? best : whole
}

function Scene({ crew, unavailable }: { crew: Crew; unavailable: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const world = useRef<CrewCove>()
  const latest = useRef(crew)
  const [walking, setWalking] = useState(false)
  const [hint, setHint] = useState('')
  const [ready, setReady] = useState(false)
  const goalId = useRef(crew.goal?.id)
  const featured = team.findIndex(bot => bot.id === crew.visit?.agent)
  const { start, route, question } = crew.progress!.buildings

  useEffect(() => { latest.current = crew }, [crew])
  useEffect(() => {
    const element = canvas.current!
    const listeners = new AbortController()
    const { signal } = listeners
    let observer: ResizeObserver | undefined
    const fail = () => { if (!signal.aborted) unavailable() }
    const init = async () => {
      const gl = element.getContext('webgl2', { antialias: true, alpha: false })
      if (!gl) return fail()
      const [{ CrewCove }, { controls }] = await Promise.all([import('@/lib/island/robots.js'), import('@/lib/island/controls.js')])
      if (signal.aborted) return
      const ui = {
        embedded: true, reduceMotion: () => document.documentElement.dataset.reduceMotion === 'on',
        meet: (i: number) => { if (team[i]) latest.current.open(team[i].id) },
        onVisit: (i?: number) => {
          if (i === 1) latest.current.open('calendar_optimization')
          else if (i === 2) latest.current.open('reflection_analysis')
          else latest.current.open('path_planning', 'path')
        },
        onFollow: setWalking, onPins: () => {}, onError: fail,
        onHelp: (text: string) => setHint(text.startsWith('Save your route') ? 'The bridge opens as you complete steps. You can talk to every robot now.' : text),
        close: () => latest.current.close(), isOpen: () => !!latest.current.visit,
      }
      const scene = new CrewCove(element, gl, ui)
      world.current = scene
      controls(scene, ui, signal)
      element.addEventListener('webglcontextlost', fail, { signal })
      const fit = () => {
        const w = element.clientWidth, h = element.clientHeight
        if (w && h) scene.resize(w, h, frame(element, w, h))
      }
      observer = new ResizeObserver(fit)
      observer.observe(element)
      window.addEventListener('hurtle:crew-layout', fit, { signal })
      window.addEventListener('resize', fit, { signal })
      fit()
      scene.update({ answers: latest.current.progress!.buildings, paused: false, company: false }, true, false)
      setReady(true)
    }
    void init().catch(fail)
    return () => {
      listeners.abort()
      observer?.disconnect()
      world.current?.dispose()
      world.current = undefined
    }
    // A visit or a new message must never recreate the WebGL scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const scene = world.current
    if (!scene || !ready) return
    const switched = goalId.current !== crew.goal?.id
    if (switched) { scene.reset(); goalId.current = crew.goal?.id }
    if (scene.featured !== featured) {
      scene.stop()
      scene.setFollow(false)
      scene.featured = featured
    }
    scene.update({ answers: { start, route, question }, paused: false, company: false }, true, !switched && !crew.paused)
  }, [ready, featured, start, route, question, crew.goal?.id, crew.paused])

  return <>
    <div className="island-water">
      <canvas ref={canvas} className="keep-colors" tabIndex={0} aria-label="You lead Hare and Turtle through Cloud Valley. Tap a robot, tap a path to walk, or use the crew buttons below."
        aria-describedby="island-help">Use the crew buttons to chat and manage your plan.</canvas>
      {!ready && <span role="status">Opening your island…</span>}
    </div>
    <div className="island-controls" role="group" aria-label="Island camera">
      <button type="button" aria-pressed={walking} onClick={() => { world.current?.setFollow(!walking); canvas.current?.focus({ preventScroll: true }) }}>
        <Footprints aria-hidden="true" size={18} />{walking ? 'Overview' : 'Walk'}
      </button>
      <button type="button" aria-label="Centre island" onClick={() => world.current?.setFollow(false)}><Crosshair aria-hidden="true" size={19} /></button>
      <button type="button" aria-label="Zoom out" onClick={() => world.current?.zoom(.83)}><Minus aria-hidden="true" size={19} /></button>
      <button type="button" aria-label="Zoom in" onClick={() => world.current?.zoom(1.21)}><Plus aria-hidden="true" size={19} /></button>
    </div>
    {hint && <p className="island-message" role="status">{hint}</p>}
    <span id="island-help" className="sr-only">Focus the island. W, A, S, D walk. Arrow keys turn the camera, plus and minus zoom, Home centres, and Enter opens your steps. Tab to reach every robot.</span>
  </>
}

export default function Island({ crew }: { crew: Crew }) {
  const [fallback, setFallback] = useState(false)
  const [map, showMap] = useState(true)
  const { goal, progress } = crew
  return <div className="island-deck" data-view={map && !fallback ? '3d' : 'crew'}>
    {goal && <div className="island-title">
      {crew.goals.length > 1 ? <label>Island for<select aria-label="Island goal" value={goal.id} onChange={e => crew.select(crew.goals.find(g => g.id === e.target.value)!)}>
        {crew.goals.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label> : <strong data-no-i18n="true">{goal.name}</strong>}
      {!fallback && progress && <button type="button" onClick={() => showMap(!map)}>{map ? 'Hide 3D' : 'Show 3D'}</button>}
    </div>}
    {map && !fallback && progress && <Scene crew={crew} unavailable={() => setFallback(true)} />}
    {fallback && <p role="status">3D isn’t available. All six crew members are here.</p>}
    {progress && <div className="island-earned">
      <p aria-live="polite">
        <TrailStamp place={!progress.buildings.start ? 'library' : !progress.buildings.route ? 'bridge' : 'lighthouse'} />
        <strong>{progress.count} of {progress.total} steps</strong> {progress.milestone}
      </p>
      <progress aria-label="Steps on this island" value={progress.count} max={progress.total} />
    </div>}
    <p className="crew-fine">{map && !fallback && progress && 'You’re in the yellow hood. Walk with Hare and Turtle or drag to look around. '}{crew.manual ? 'Choose a robot for planning controls.' : map && !fallback && progress ? 'Tap a robot to chat.' : 'Choose a robot to chat.'}</p>
    <Roster crew={crew} />
  </div>
}