// These IDs are both URL components and keys in the saved weekly checklist.
/** @param {unknown} value @returns {value is string} */
export function validTaskId(value) {
  return typeof value === 'string' && !!value && value === value.trim() && value.length <= 120 && !(value in Object.prototype)
}

/** @param {{priority?: string, time?: string, startTime?: string, start_time?: string} | null} task */
export function keptOnBreak(task) {
  const time = String(task?.time || task?.startTime || task?.start_time || '').trim()
  return task?.priority === 'essential' || /^([01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)
}