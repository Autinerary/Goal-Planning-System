import placesData from './places.json'
import { townIndex } from './towns.js'

/** The Canadian towns this server knows (scripts/places/build-gazetteer.mjs). */
export const towns = townIndex((placesData as unknown as { places: [string, string, number, number, number, string, string?, string?][] }).places || [])
