// Nine beds on the near shore. Once planted, the next pass changes the
// colour and height of one bed at a time. A pure projection, not an XP log.
const palette = ['#f34e86', '#ff9a32', '#784bd4', '#00babb', '#d73865']

/** @param {number} count */
export function gardenBeds(count) {
  const earned = Number.isSafeInteger(count) && count > 0 ? count : 0
  return Array.from({ length: 9 }, (_, i) => {
    const level = Math.max(0, Math.ceil((earned - i) / 9))
    return {
      visible: level > 0,
      colour: palette[(i + Math.max(0, level - 1)) % palette.length],
      height: 1 + ((level + i) % 3) * .16,
    }
  })
}