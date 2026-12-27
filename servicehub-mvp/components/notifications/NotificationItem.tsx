'use client'

import Link from 'next/link'
import { Bell, X } from 'lucide-react'
import type { Notification } from '@/types/database'
import { sameSiteLink } from '@/components/ui/safeNext'
import { useLanguage } from '@/components/layout/Language'

const UNITS = [[525_600, 'year'], [43_200, 'month'], [1440, 'day'], [60, 'hour'], [1, 'minute']] as const
/** “3 days ago”, in the page's language. */
function since(date: string, lang: string) {
  const minutes = (Date.parse(date) - Date.now()) / 60_000
  if (!Number.isFinite(minutes)) return ''
  const [size, unit] = UNITS.find(([size]) => Math.abs(minutes) >= size) ?? [1, 'minute']
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(Math.round(minutes / size), unit)
}

interface NotificationItemProps {
  notification: Notification
  onMarkAsRead?: (id: string) => void
  onDelete?: (id: string) => void
  showDelete?: boolean
}

export default function NotificationItem({
  notification,
  onMarkAsRead,
  onDelete,
  showDelete = false,
}: NotificationItemProps) {
  const { lang } = useLanguage()
  const handleClick = () => {
    if (!notification.read && onMarkAsRead) {
      onMarkAsRead(notification.id)
    }
  }

  const handleDelete = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (onDelete) {
      onDelete(notification.id)
    }
  }

  const content = (
    <div
      className={`p-4 rounded-lg border transition-colors ${
        notification.read
          ? 'bg-gray-50 border-gray-200'
          : 'bg-blue-50 border-blue-200 hover:bg-blue-100'
      }`}
      onClick={handleClick}
    >
      <div className="flex items-start gap-3">
        <div className={`flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${
          notification.read ? 'bg-gray-200' : 'bg-blue-500'
        }`}>
          <Bell className={`w-5 h-5 ${notification.read ? 'text-gray-600' : 'text-white'}`} aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 mb-1">
            <h3 className={`text-sm font-semibold ${
              notification.read ? 'text-gray-700' : 'text-gray-900'
            }`}>
              {notification.title}
            </h3>
            {showDelete && onDelete && (
              <button
                onClick={handleDelete}
                className="flex-shrink-0 p-1 text-gray-400 hover:text-red-600 rounded transition-colors"
                aria-label="Delete notification"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className={`text-sm mb-2 ${
            notification.read ? 'text-gray-600' : 'text-gray-700'
          }`}>
            {notification.message}
          </p>
          <div className="flex items-center justify-between">
            <time className="text-xs text-gray-500">
              {since(notification.created_at, lang)}
            </time>
            {!notification.read && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                New
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  // Only a path on this site becomes a link. A notification's link comes from
  // data, and a "javascript:" or outside address in it must never be followed
  // (bug audit, 17 November 2026, item 1). Anything else shows without a link.
  const href = sameSiteLink(notification.link)
  if (href) {
    return (
      <Link href={href} className="block hover:no-underline">
        {content}
      </Link>
    )
  }

  return content
}