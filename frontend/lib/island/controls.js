// A touch may be a walk, an orbit or a pinch, but cannot be two of them.
// The keyboard stays out of the way of radio buttons and native dialogs.
export function controls(world,ui,signal) {
  const canvas=world.canvas, pointers=new Map()
  let dragged=false, origin=null
  const distance=()=>{
    const [a,b]=pointers.values()
    return Math.hypot(a.x-b.x,a.y-b.y)
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0 || pointers.size>=2) return
    canvas.setPointerCapture(e.pointerId)
    canvas.focus({preventScroll:true})
    ui.onHelp('')
    const point={x:e.clientX,y:e.clientY}
    if(!pointers.size) { origin=point; dragged=false }
    else dragged=true
    pointers.set(e.pointerId,point)
  },{signal})
  canvas.addEventListener('pointermove',e=>{
    const old=pointers.get(e.pointerId)
    if(!old) return
    const at={x:e.clientX,y:e.clientY}
    if(pointers.size===2) {
      const before=distance()
      pointers.set(e.pointerId,at)
      if(before>5) {
        const [a,b]=pointers.values(), r=canvas.getBoundingClientRect()
        world.zoom(distance()/before,(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top)
      }
      return
    }
    if(!dragged && Math.hypot(origin.x-at.x,origin.y-at.y)<5) return
    dragged=true
    canvas.classList.add('dragging')
    world.turn(5.5*(at.x-old.x)/Math.max(520,world.w),3.2*(at.y-old.y)/Math.max(440,world.h))
    pointers.set(e.pointerId,at)
  },{signal})
  function release(e) {
    if(!pointers.delete(e.pointerId)) return
    if(!pointers.size) {
      canvas.classList.remove('dragging')
      if(e.type==='pointerup' && !dragged) {
        const r=canvas.getBoundingClientRect()
        world.tap(e.clientX-r.left,e.clientY-r.top)
      }
    }
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,release,{signal})
  canvas.addEventListener('wheel',e=>{
    if(e.ctrlKey || e.metaKey || (ui.embedded && document.activeElement!==canvas)) return
    e.preventDefault()
    const amount=e.deltaY*(e.deltaMode===1?14:1)
    const r=canvas.getBoundingClientRect()
    world.zoom(Math.exp(-Math.sign(amount)*Math.min(Math.abs(amount)*.0015,.34)),e.clientX-r.left,e.clientY-r.top)
  },{passive:false,signal})
  window.addEventListener('keydown',e=>{
    if(!world.visible || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || document.querySelector('dialog[open]')) return
    if(ui.embedded && e.target!==canvas) return
    if(e.key==='Escape') {
      if(ui.isOpen()) ui.close()
      else world.setFollow(false)
      return
    }
    if(e.target.closest?.('input,textarea,select,[contenteditable],#sheet')) return
    const key=e.key.toLowerCase()
    if(key==='enter' && e.target===canvas) ui.onVisit()
    else if('wasd'.includes(key) && key.length===1) world.moveKey(key,true)
    else if(key==='arrowleft' || key==='arrowright') world.turn(key==='arrowright'?-.115:.115,0)
    else if(key==='arrowup' || key==='arrowdown') world.turn(0,key==='arrowup'?.074:-.074)
    else if(key==='home') world.setFollow(false)
    else if(key==='+' || key==='=' || key==='-') world.zoom(key==='-'?.85:1/.85)
    else return
    e.preventDefault()
  },{signal})
  window.addEventListener('keyup',e=>world.moveKey(e.key.toLowerCase(),false),{signal})
  canvas.addEventListener('blur',()=>{if(world.keys.size) world.stop()},{signal})
  window.addEventListener('blur',()=>world.stop(),{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden) world.stop()},{signal})
}