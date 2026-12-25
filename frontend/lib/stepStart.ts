import type { IslandStep } from './islandPlan'

/** A starting action with a visible stopping point. Never change a saved step here. */
export function firstMove(step: Pick<IslandStep, 'name' | 'tasks'>) {
  const name = step.name.trim()
  const first = step.tasks.map(t => t.name?.trim() || t.title?.trim()).find(t => t && t.toLowerCase() !== name.toLowerCase())
  if (first) return { name: first, description: `Try just “${first}”. Leave the other tasks for later.` }
  if (/\b(?:transport(?:ation)?|commut\w*|bus|transit|train|travel|ride)\b/i.test(name)) return {
    name: 'Find one route and its fare', description: 'Enter the start and destination in a trip planner. Note the fare and one arrival time. Stop before booking.',
  }
  if (/\b(?:accommodations?|assessments?|accessibility|disability services)\b/i.test(name)) return {
    name: 'Draft one question for accessibility services', description: 'Write: “What support can I try while I wait for documentation, and can we meet online?” Keep it as a draft. You do not have to disclose a diagnosis.',
  }
  if (/\b(?:email|call|contact|reach out|message|appointment|book)\b/i.test(name)) return {
    name: 'Find one contact and write the opening line', description: `For “${name}”, fill in: “Hi, could you tell me how to ___?” No need to send or call yet.`,
  }
  if (/\b(?:apply|application|form|bursary|financial aid|funding|scholarship)\b/i.test(name)) return {
    name: 'Find the application deadline', description: 'Open the official application page. Copy the due date or the first document it asks for. Leave the form for later.',
  }
  if (/\b(?:essay|study|assignment|read|write|exam|practice|practise|course|homework)\b/i.test(name)) return {
    name: 'Write one question to answer', description: `Open the material for “${name}”. Turn the first heading into a question. Stop before answering it.`,
  }
  if (/\b(?:budget|money|costs?|fees?|afford|pay)\b/i.test(name)) return {
    name: 'Write down one cost', description: 'Choose one expense and note the amount, or write “price unknown” and who to ask. No purchase needed.',
  }
  return { name: 'Identify one thing you need to start', description: `For “${name}”, complete this sentence: “The first thing I need in front of me is ___.” Find just that item, link or contact, then pause.` }
}