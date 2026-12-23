// Two fictional examples. No inference, matching, calendar access or live listings.
// The goal chooses a route; the person's actions (not the bots) build its landmarks.
export const goals = [
  {
    name:'Get my first job', island:'Career Cove', focus:'Interview prep',
    obstacle:'Interviews make me nervous.', icon:'sign',
    pattern:'Start with a familiar project. A concrete example is easier to practise than a whole interview script.',
    after:'Next, pick one job posting and tailor the résumé line to it. This practice run hasn’t sent an application.',
    milestones:[
      {
        title:'Pick a strength', minutes:5, prompt:'Think of a project that went well. What did you bring to it?',
        shorter:{title:'Choose one word', minutes:1, prompt:'Which sounds more like you: organized or curious?'},
        tool:'Try this prompt: “When someone needs my help, what do they ask me to do?”',
        options:[['book','Keeping things organized','My strength: keeping things organized.'],['leaf','Finding new solutions','My strength: finding new solutions.']],
      },
      {
        title:'Draft a résumé line', minutes:10, prompt:'Pick a sample line for your résumé. In a real application, use your own experience.',
        shorter:{title:'Save a sentence starter', minutes:2, prompt:'No need to finish a sentence. Choose how to start it.'},
        tool:'A simple résumé formula: “I did [action] so that [result].”',
        options:[['note','Organized a team checklist so everyone knew their next task.'],['pen','Found a faster way to sort supplies so the team could start on time.']],
        starters:[['note','Organized a team checklist so…'],['pen','Found a faster way to…']],
      },
      {
        title:'Practise three answers', minutes:15, prompt:'What are you good at? When did you use that skill? What changed? Try a response, then choose your practice format.',
        shorter:{title:'Practise one answer', minutes:3, prompt:'Just one question: “What are you good at?” You can try a single sentence.'},
        tool:'Try this opening: “One thing I’m good at is … For example …” No microphone needed.',
        options:[['note','Practise out loud'],['pen','Write it down']],
      },
    ],
  },
  {
    name:'Visit a campus', island:'Campus Cove', focus:'Visit prep',
    obstacle:'I’m worried about getting lost.', icon:'map',
    pattern:'An unfamiliar place can feel simpler with one meeting point, a way to find it and a question you can show someone.',
    after:'Next, check opening hours and save directions before going. Planning a visit is different from making the trip.',
    milestones:[
      {
        title:'Pick a first stop', minutes:5, prompt:'Picture arriving on campus. Which place would you like to find first?',
        shorter:{title:'Indoors or outdoors?', minutes:1, prompt:'No research yet. Choose the setting that feels easier.'},
        tool:'A meeting point can be a building entrance or a landmark you can see from the bus stop.',
        options:[['book','The campus library','Start at the campus library.'],['leaf','A garden or courtyard','Start in a garden or courtyard.']],
      },
      {
        title:'Plan the route', minutes:10, prompt:'How will you find your first stop from the main entrance?',
        shorter:{title:'Pick one source of help', minutes:2, prompt:'Decide where to look for help. Leave the full route for later.'},
        tool:'Save a campus map for offline use or show someone this phrase: “Could you point me the right way?”',
        options:[['map','Use a campus map','Use a campus map for directions.'],['sign','Ask at the welcome desk','Ask at the welcome desk for directions.']],
      },
      {
        title:'Prepare a question', minutes:5, prompt:'Which question would you like to ask on the day?',
        shorter:{title:'Save a question to show', minutes:1, prompt:'You can show the question on your phone instead of saying it out loud.'},
        tool:'Put the question next to your directions so you can find both when you arrive.',
        options:[['note','Where can I take a quiet break?'],['time','When is the next tour?']],
      },
    ],
  },
]

const sites = [
  {slot:'start', name:'Library or garden', variants:['library','garden'], built:['Library','Garden']},
  {slot:'route', name:'Bridge', variants:['map','desk'], built:['Footbridge','Lantern bridge']},
  {slot:'question', name:'Lighthouse', variants:['break','tour'], built:['Lighthouse','Lighthouse']},
]
export const blank = goal => ({goal, picks:[null,null,null], light:[false,false,false]})
export function valid(plan) {
  return (plan?.goal === 0 || plan?.goal === 1) &&
    Array.isArray(plan.picks) && plan.picks.length === 3 && plan.picks.every(n => n === null || n === 0 || n === 1) &&
    Array.isArray(plan.light) && plan.light.length === 3 && plan.light.every(x => typeof x === 'boolean')
}

// Every view, the downloadable plan and the six agent reports use this same projection.
export function pathFor(plan) {
  const goal = goals[plan.goal]
  const buildings = {}
  const steps = goal.milestones.map((milestone, i) => {
    const site = sites[i], pick = plan.picks[i], done = pick !== null
    const smaller = plan.light[i]
    const task = smaller ? {...milestone, ...milestone.shorter} : milestone
    const options = smaller && milestone.starters ? milestone.starters : milestone.options
    const place = done ? site.built[pick] : site.name
    if (done) buildings[site.slot] = site.variants[pick]
    const result = done ? options[pick][2] || options[pick][1] : ''
    return {...task, i, place, options, done, pick, result, smaller, day:['Mon','Wed','Fri'][i]}
  })
  const next = steps.findIndex(s => !s.done)
  return {goal, steps, buildings, next, count:steps.filter(s => s.done).length}
}

export function report(who, path, selected, feedback, started) {
  const {goal, steps, next} = path, step = steps[selected]
  switch (who) {
    case 0: return `“${goal.obstacle}” ${goal.pattern}`
    case 1: return `For “${goal.name}” I’d start with ${goal.focus.toLowerCase()}: ${steps.map(s => s.title.toLowerCase()).join(' → ')}.`
    case 2: return step.tool
    case 3: return steps.map(s => `${s.day} · ${s.minutes} min — ${s.title}`).join('\n')
    case 4: return feedback || (started && next < 0 ? 'How did those three steps feel?' : 'What made today easier or harder? We can talk, or you can write a sample journal entry.')
    case 5: return step.smaller ? `You chose “${step.title}”. The sample schedule now allows ${step.minutes} min.` :
      step.done ? 'Your saved work stays on the island.' : `If “${step.title}” feels too big, try “${step.shorter.title}” instead (${step.shorter.minutes} min).`
  }
}