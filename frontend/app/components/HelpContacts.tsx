import { DIRECTORY, smsHref, worldHelp } from '@/lib/worldHelp.js'

// Give each link its own tap area instead of expanding over the emergency advice above it.
const link = 'inline-flex min-h-[44px] max-w-full items-center font-semibold text-indigo-900 underline underline-offset-2'

/** Static contacts. No sign-in, AI, location request, browser inference or outbound request on render.
 * 911 and 9-8-8 are never behind a click: only the other numbers are folded away. */
export default function HelpContacts({ lang }: { lang: string }) {
  const words = worldHelp(lang)
  const contacts = (lines: typeof words.lines) => lines.map(line => <li key={line.name}>
    <strong>{line.name}:</strong> {line.how}
    <div className="flex flex-wrap items-center gap-x-3">
      {line.sms && <a href={smsHref(line.sms, line.smsBody)} aria-label={`${words.text} · ${line.name}`} className={`${link} py-2`}>{words.text}</a>}
      {line.sms && <span>{words.or}</span>}
      <a href={`tel:${line.tel}`} aria-label={`${words.call} · ${line.name}`} className={`${link} py-2`}>{words.call}</a>
    </div>
  </li>)
  return <div className="tap-dense mt-2 space-y-2 break-words text-sm text-slate-900" translate="no" data-no-i18n="true">
    <p className="font-semibold">{words.danger}</p>
    <ul className="space-y-1">{contacts(words.lines.slice(0, 2))}</ul>
    <p><a className={link} href={DIRECTORY} rel="noreferrer noopener" referrerPolicy="no-referrer">{words.choose} · Find A Helpline</a></p>
    <p>{words.options}</p>
    <details className="rounded-lg border border-amber-300 bg-white px-3">
      <summary className="cursor-pointer py-3 font-semibold">{words.region}</summary>
      <ul className="space-y-2 pb-2">{contacts(words.lines.slice(2))}</ul>
    </details>
    <p className="text-xs text-slate-700">{words.note}</p>
  </div>
}