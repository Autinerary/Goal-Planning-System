import data from './otherWords.json'
import placesData from './places.json'
import { otherWords, plainKey, type Reading } from './otherWords.js'

let reader: ReturnType<typeof otherWords> | undefined

/** What somebody typed, in English when it is in one of the six other languages. Server only: the word list is long. */
export const readTyped = (typed: string, page?: string): Reading =>
  (reader ??= otherWords(data, (placesData as unknown as { places: [string][] }).places.map(([name]) => plainKey(name))))(typed.slice(0, 1000), page)
