import type { Picture } from '@/lib/images/listing'

/** A single local sheet, shared by the home shortcuts and category covers. */
export const paper: Record<Picture, string> = {
  books: '#dcecfb', school: '#ffedca', work: '#d9eee6', family: '#f8dedb', park: '#ddf1e4',
  care: '#d5edea', talk: '#ece1fd', home: '#fce8cb', food: '#f5eac6', wallet: '#ffeabb',
  rest: '#dbeafc', notes: '#f9dfd8', sound: '#ece3f7', device: '#dde9fd', shop: '#f6e3cf', map: '#d5ebe3',
}

export default function FieldGuide({ picture, className }: { picture: Picture; className?: string }) {
  return (
    <svg viewBox="0 0 144 112" aria-hidden="true" focusable="false" className={className} data-picture={picture}
      stroke="#353649" strokeWidth="2.75" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <use href={`/field-guide.svg#${picture}`} />
    </svg>
  )
}