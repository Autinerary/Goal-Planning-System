import assert from 'node:assert/strict'
import { categoryPicture, isLogo, photoChoices, photoSource } from './listing.ts'

// Open Food Facts and its sisters: one credit, the product page from the barcode folders.
assert.deepEqual(photoSource('https://images.openfoodfacts.org/images/products/006/810/005/8611/front_en.36.400.jpg'),
  { credit: 'Open Food Facts, CC BY-SA', href: 'https://world.openfoodfacts.org/product/0068100058611' })
assert.deepEqual(photoSource('https://images.openfoodfacts.org/images/products/06265810/front_en.3.400.jpg'),
  { credit: 'Open Food Facts, CC BY-SA', href: 'https://world.openfoodfacts.org/product/06265810' })
assert.equal(photoSource('https://images.openbeautyfacts.org/images/products/333/787/579/5456/front_en.14.400.jpg').credit, 'Open Beauty Facts, CC BY-SA')
assert.equal(photoSource('https://images.openproductsfacts.org/images/products/003/077/218/0167/front_en.4.400.jpg').href,
  'https://world.openproductsfacts.org/product/0030772180167')
assert.deepEqual(photoSource('https://covers.openlibrary.org/b/id/6396708-L.jpg'), { credit: 'Cover from Open Library', href: 'https://openlibrary.org' })
// Wikimedia Commons: the file page, from a thumbnail on either host or from the original; no credit (stored per file).
assert.deepEqual(photoSource('https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/BloorGladBiblio.jpg/960px-BloorGladBiblio.jpg?utm_source=commons.wikimedia.org'),
  { href: 'https://commons.wikimedia.org/wiki/File:BloorGladBiblio.jpg' })
assert.deepEqual(photoSource('https://upload.wikimedia.org/wikipedia/commons/0/0e/Hart_House%2C_Toronto.jpg'),
  { href: 'https://commons.wikimedia.org/wiki/File:Hart_House%2C_Toronto.jpg' })
assert.equal(photoSource('https://example.com/photo.jpg'), null)
assert.equal(photoSource('not a url'), null)
assert.equal(photoSource(null), null)
assert.equal(isLogo('Logo: Royal Bank of Canada · Public domain, via Wikimedia Commons'), true)
assert.equal(isLogo(' logo: Freshii'), true)
assert.equal(isLogo('Drm310 at English Wikipedia via Wikimedia Commons (CC BY 3.0)'), false)
assert.equal(isLogo(null), false)

assert.deepEqual(photoChoices({}), [])
assert.deepEqual(photoChoices({ image_url: ' ', image_urls: [null, '', '   '] }), [])
assert.deepEqual(photoChoices({ image_url: ' /front.jpg ', image_urls: ['', '/front.jpg', ' /back.jpg '] }), ['/front.jpg', '/back.jpg'])
assert.deepEqual(photoChoices({ image_url: '/park.jpg', image_is_generic: true }), ['/park.jpg'])
assert.equal(categoryPicture(' EDUCATION '), 'school')
assert.equal(categoryPicture('community centre'), 'talk')
assert.equal(categoryPicture('Employment'), 'work')
assert.equal(categoryPicture('Therapist'), 'care')
assert.equal(categoryPicture('Unknown'), 'map')
assert.equal(categoryPicture('unknown', 'other'), 'shop')
assert.equal(categoryPicture('noise-reduction', 'sensory'), 'sound')
assert.equal(categoryPicture('books-guides', 'books'), 'books')
console.log('listing images: ok')