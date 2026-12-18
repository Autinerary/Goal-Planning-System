import assert from 'node:assert/strict'
import { googleMapsHref, isPrivatePlace, streetViewHref, streetViewImageSrc, streetViewLocation, streetViewSize } from './google-links.ts'

// Street View at the listing's point, with no heading so Google faces the place.
assert.equal(streetViewHref(43.6532, -79.3832), 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=43.6532,-79.3832')
assert.equal(streetViewHref('44.6488', '-63.5752'), 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=44.6488,-63.5752')
assert.equal(streetViewHref(null, -79.38), null)
assert.equal(streetViewHref(43.65, undefined), null)
assert.equal(streetViewHref('', ''), null)
assert.equal(streetViewHref(0, 0), null)
assert.equal(streetViewHref(91, 10), null)
assert.equal(streetViewHref('north', 10), null)

// The place's page, by name and address; a name alone gets no link.
assert.equal(googleMapsHref('Toronto Public Library - Palmerston', { address: '560 Palmerston Ave', city: 'Toronto', province: 'ON', postal_code: 'M6G 2P7' }),
  'https://www.google.com/maps/search/?api=1&query=Toronto%20Public%20Library%20-%20Palmerston%2C%20560%20Palmerston%20Ave%2C%20Toronto%2C%20ON%2C%20M6G%202P7')
assert.equal(googleMapsHref('Kopko Park', { city: 'Toronto' }), 'https://www.google.com/maps/search/?api=1&query=Kopko%20Park%2C%20Toronto')
assert.equal(googleMapsHref('Café & Co #2', { address: '1 Rue Saint-Denis' }), 'https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20%26%20Co%20%232%2C%201%20Rue%20Saint-Denis')
// An address that already names its city and province says them once.
assert.equal(googleMapsHref('Yes I Can! Nursery School', { address: '25 Old York Mills Rd., Toronto, ON', city: 'Toronto', province: 'ON' }),
  'https://www.google.com/maps/search/?api=1&query=Yes%20I%20Can!%20Nursery%20School%2C%2025%20Old%20York%20Mills%20Rd.%2C%20Toronto%2C%20ON')
assert.equal(googleMapsHref('NAIT', { address: '11762 - 106 Street, Edmonton, AB, Canada, T5G 2R1', city: 'Edmonton', province: 'AB', postal_code: 'T5G  2R1' }),
  'https://www.google.com/maps/search/?api=1&query=NAIT%2C%2011762%20-%20106%20Street%2C%20Edmonton%2C%20AB%2C%20Canada%2C%20T5G%202R1')
// ...matched as whole words: "Palmerston" doesn't name the province ON, and "Élisabeth" doesn't name a town called Élis.
assert.equal(googleMapsHref('TPL', { address: '560 Palmerston Avenue', province: 'ON' }),
  'https://www.google.com/maps/search/?api=1&query=TPL%2C%20560%20Palmerston%20Avenue%2C%20ON')
assert.equal(googleMapsHref('Bibliothèque', { address: '12 Rue Bélanger, Montréal', city: 'Montréal', province: 'QC' }),
  'https://www.google.com/maps/search/?api=1&query=Biblioth%C3%A8que%2C%2012%20Rue%20B%C3%A9langer%2C%20Montr%C3%A9al%2C%20QC')
assert.equal(googleMapsHref('Centre', { address: '5 Rue Sainte-Élisabeth', city: 'Élis' }),
  'https://www.google.com/maps/search/?api=1&query=Centre%2C%205%20Rue%20Sainte-%C3%89lisabeth%2C%20%C3%89lis')
assert.equal(googleMapsHref('Kopko Park', { province: 'ON', postal_code: 'M6G 2P7' }), null)
assert.equal(googleMapsHref('Kopko Park', null), null)
assert.equal(googleMapsHref('  ', { city: 'Toronto' }), null)

// Street View pictures: where to look, at what size, and the address Google gets.
assert.equal(streetViewLocation({ lat: 43.6650942, lng: -79.414169 }), '43.6650942,-79.414169')
assert.equal(streetViewLocation({ lat: '44.6488', lng: '-63.5752', address: '1 Main St' }), '44.6488,-63.5752')
assert.equal(streetViewLocation({ address: '11762 - 106 Street, Edmonton, AB, Canada, T5G 2R1', city: 'Edmonton', province: 'AB' }),
  '11762 - 106 Street, Edmonton, AB, Canada, T5G 2R1')
assert.equal(streetViewLocation({ address: '25 Old York Mills Rd.', city: 'Toronto', province: 'ON' }), '25 Old York Mills Rd., Toronto, ON')
assert.equal(streetViewLocation({ address: 'Toronto, ON', city: 'Toronto' }), null) // a city alone shows some street in town
assert.equal(streetViewLocation({ city: 'Toronto' }), null)
assert.equal(streetViewLocation(null), null)
assert.equal(streetViewSize({ width: 410, height: 200 }), '640x312') // a card (2.05 wide)
assert.equal(streetViewSize({ width: 760, height: 384 }), '640x323') // a listing page's picture, at its height limit
assert.equal(streetViewSize({ width: 256, height: 240 }), '640x600') // a narrow list row
assert.equal(streetViewSize({ width: 160, height: 240 }), '427x640') // taller than wide
assert.equal(streetViewSize({ width: 4000, height: 10 }), '640x64')
assert.equal(streetViewSize({ width: 0, height: 200 }), null)
const src = streetViewImageSrc('KEY_x', { lat: 43.6650942, lng: -79.414169 }, { width: 410, height: 200 })
assert.equal(src, 'https://maps.googleapis.com/maps/api/streetview?size=640x312&location=43.6650942%2C-79.414169&radius=200&fov=80&pitch=5&source=outdoor&return_error_code=true&key=KEY_x')
assert.equal(streetViewImageSrc('', { lat: 43.66, lng: -79.41 }, { width: 410, height: 200 }), null)
assert.equal(streetViewImageSrc('KEY_x', { city: 'Toronto' }, { width: 410, height: 200 }), null)
assert.equal(streetViewImageSrc('KEY_x', { lat: 43.66, lng: -79.41 }, { width: 0, height: 0 }), null)

// Places whose front door we don't show.
assert.equal(isPrivatePlace('Shelter'), true)
assert.equal(isPrivatePlace(' supported housing '), true)
assert.equal(isPrivatePlace('Child Care'), true)
assert.equal(isPrivatePlace('Library'), false)
assert.equal(isPrivatePlace(null), false)

console.log('google links: ok')
