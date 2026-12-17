import assert from 'node:assert/strict'
import { categoryPicture, photoChoices } from './listing.ts'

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