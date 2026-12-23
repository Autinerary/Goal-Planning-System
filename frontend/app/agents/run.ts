'use client'

/**
 * Where one of the person's agents runs (lib/agents.ts), from this browser: on their device with their own model (the
 * settings in Use my own model), or on our cloud model with the model they chose in Settings.
 */
import { Agent, Runner, cloudRunner, deviceRunner } from '@/lib/agents'
import { loadOwnModel, pingOwnModel } from '@/lib/localModel'
import { toLlmConfig } from '@/lib/modelPrefs'

export function runnerFor(agent: Agent, context: string): Runner {
  return agent.runsOn === 'cloud' ? cloudRunner(agent, context, toLlmConfig()) : deviceRunner(agent, context, loadOwnModel())
}

/** Where it runs, in words, and whether it can run now. */
export async function whereItRuns(agent: Agent): Promise<{ ready: boolean; words: string }> {
  if (agent.runsOn === 'cloud') {
    return { ready: true, words: 'Answers online. Your messages and the information you allow are sent to the AI provider.' }
  }
  const settings = loadOwnModel()
  const ping = await pingOwnModel(settings)
  if (ping.ok && ping.hasModel) {
    return { ready: true, words: 'Answers and safety checks run on this device. Your messages stay here.' }
  }
  return { ready: false, words: 'This device isn’t ready to answer yet. Check your device setup in Settings. Nothing was sent online.' }
}
