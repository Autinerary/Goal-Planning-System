// This order belongs to the artwork, not the saved plan. Use id for all plan lookups.
export const team = /** @type {const} */ ([
  {id:'pattern_recognition', number:2, name:'Explorer', paint:'#27b3b8', job:'Try a different approach'},
  {id:'path_planning', number:1, name:'Architect', paint:'#efa32b', job:'Plan the next step'},
  {id:'tool_recommendation', number:3, name:'Scout', paint:'#62b66a', job:'Find useful tools'},
  {id:'calendar_optimization', number:6, name:'Timekeeper', paint:'#438be2', job:'Make time for a task'},
  {id:'reflection_analysis', number:4, name:'Observer', paint:'#ac7be4', job:'Talk or write in your journal'},
  {id:'adaptation', number:5, name:'Engineer', paint:'#f17154', job:'Make a step easier'},
])

// The crew page needs the official order, not the internal prompt catalogue.
export const planCrew = [...team].sort((a, b) => a.number - b.number)

// Only the six fixed drawings are allowed here. Messages and plan data never enter SVG.
export function portrait(i) {
  const accent=team[i].paint
  const tool=[
    '<g fill="#17364a"><circle cx="22" cy="38" r="6"/><circle cx="36" cy="38" r="6"/></g><path stroke="#95fff2" stroke-width="5" stroke-linecap="round" d="M22 38h.1M36 38h.1"/>',
    '<path d="M11 19Q12 5 28 5T45 19M8 19H48" stroke="#ae5a17" stroke-width="3" fill="#ffc347"/><path d="M28 7v7" stroke="#fff7c1" stroke-width="4"/>',
    '<path d="M15 39L28 43 41 39V49L28 52 15 49Z" fill="#fff8d6" stroke="#275e4d" stroke-width="2"/>',
    '<circle cx="31" cy="44" r="8" fill="#fff6cb" stroke="#1b5576" stroke-width="2"/><path d="M31 39v5l4 2" fill="none" stroke="#1b5576" stroke-width="2"/>',
    '<g fill="none" stroke="#ffc156" stroke-width="3"><circle cx="35" cy="26" r="8"/><path d="M41 32l6 7"/></g>',
    '<path d="M41 49 48 34M46 28q-5 7 2 8t6-5" stroke="#1b4052" fill="none" stroke-width="5" stroke-linecap="round"/>',
  ][i]
  return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="bot" viewBox="0 0 56 56"><circle cx="28" cy="28" r="27" fill="${accent}"/><path stroke="#183549" stroke-width="2.5" d="M28 16V7"/><circle cx="28" cy="7" r="3" fill="#fff7dc"/>
    <rect x="14" y="36" width="28" height="16" rx="9" fill="#173646"/><rect x="17" y="37" width="22" height="14" rx="6" fill="${accent}"/>
    <rect x="6" y="21" width="44" height="13" rx="6" fill="#173646"/><rect x="10" y="12" width="36" height="27" rx="12" fill="#fff8dc"/>
    <rect x="14" y="17" width="28" height="18" rx="8" fill="#163447"/><path d="M22 24v5m12-5v5" stroke-width="4" stroke="#9ffff3" stroke-linecap="round"/>${tool}</svg>`
}