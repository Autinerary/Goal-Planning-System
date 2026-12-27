'use client'

import RelationshipBadge from '@/components/community/RelationshipBadge'
import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Reply, Trash2 } from 'lucide-react'
import type { CommunityAnswerNode } from '@/types/community'
import VoteButton from './VoteButton'
import Markdown from './Markdown'
import BadgeList from './BadgeList'
import HelpfulPoints from './HelpfulPoints'
import ReportButton from './ReportButton'
import AnswerComposer from './AnswerComposer'

interface ThreadedAnswerProps {
  answer: CommunityAnswerNode
  postId: string
  viewerCanAccept: boolean
  onAccept: (answer: CommunityAnswerNode) => void
  onReply: () => void
  /** Reloads the thread once an answer has been deleted. */
  onDeleted: () => void | Promise<void>
  depth?: number
}

const MAX_VISIBLE_DEPTH = 4

export default function ThreadedAnswer({
  answer,
  postId,
  viewerCanAccept,
  onAccept,
  onReply,
  onDeleted,
  depth = 0,
}: ThreadedAnswerProps) {
  const [replyOpen, setReplyOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const indent = Math.min(depth, MAX_VISIBLE_DEPTH)

  // Riipen Labs, Group 34: "give users the ability to delete their own
  // comments". The route soft-deletes; reloading then drops the answer from
  // the thread the same way the API leaves out every deleted answer, and
  // buildAnswerTree shows any replies to it as top-level answers.
  const deleteAnswer = async () => {
    if (deleting) return
    if (!confirm('Delete this answer? This cannot be undone.')) return
    setDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch(`/api/community/answers/${answer.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`Delete failed (${res.status})`)
    } catch {
      setDeleteError('This answer could not be deleted. Please try again.')
      setDeleting(false)
      return
    }
    await onDeleted()
    setDeleting(false)
  }

  return (
    <div
      className={`relative ${indent > 0 ? 'pl-4 sm:pl-6 border-l-2 ' + (answer.is_accepted ? 'border-emerald-300' : 'border-gray-200') : ''}`}
      style={{ marginLeft: indent === 0 ? 0 : 0 }}
    >
      <div
        className={`flex gap-3 items-start py-4 ${answer.is_accepted ? 'bg-emerald-50/40 rounded-lg px-3' : ''}`}
      >
        {/* viewer_can_edit is set only for the answer's author. */}
        <VoteButton
          score={answer.score}
          viewerVote={answer.viewer_vote}
          targetType="answer"
          targetId={answer.id}
          size="sm"
          isOwn={answer.viewer_can_edit}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-sm text-gray-600 mb-2 flex-wrap">
            {answer.is_accepted && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-600 text-white">
                <CheckCircle2 className="w-3 h-3" />
                Accepted
              </span>
            )}
            <Link
              href={`/community/profile/${answer.author.user_id}`}
              className="font-medium text-blue-700 underline underline-offset-2" data-no-i18n="true"
            >
              {answer.author.pseudonym}
            </Link>
            <RelationshipBadge relationship={answer.author_relationship} />
            <span aria-hidden="true">·</span>
            <HelpfulPoints karma={answer.author.karma} className="text-xs" />
            <BadgeList badges={answer.author.top_badges} max={2} />
            <span className="ml-auto text-xs text-gray-400">
              {new Date(answer.created_at).toLocaleString()}
            </span>
          </div>
          {/* The passage this reply was written about (Odosa's "Comment on"),
              so the reply reads in context rather than as a non-sequitur. */}
          {answer.quoted_text && (
            <blockquote className="mb-2 border-l-4 border-purple-300 bg-purple-50 px-3 py-1.5 text-xs italic text-purple-900">
              &ldquo;{answer.quoted_text}&rdquo;
            </blockquote>
          )}
          <Markdown source={answer.body_markdown} />
          {answer.image_urls?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {answer.image_urls.map((u) => (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={u}
                  src={u}
                  alt="attachment"
                  className="max-h-48 rounded-lg border border-gray-200"
                />
              ))}
            </div>
          )}
          <div className="mt-3 flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setReplyOpen((o) => !o)}
              className="inline-flex items-center gap-1 text-gray-500 hover:text-blue-600"
            >
              <Reply className="w-3.5 h-3.5" />
              Reply
            </button>
            {viewerCanAccept && !answer.is_accepted && (
              <button
                type="button"
                onClick={() => onAccept(answer)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mark as solution…
              </button>
            )}
            <ReportButton targetType="answer" targetId={answer.id} />
            {/* Author only, like the post's Delete. viewer_can_delete also
                covers admins, who moderate through the report queue. */}
            {answer.viewer_can_edit && (
              <button
                type="button"
                onClick={deleteAnswer}
                disabled={deleting}
                className="inline-flex items-center gap-1 text-gray-500 hover:text-rose-600 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            )}
          </div>
          {deleteError && (
            <p className="mt-2 text-xs text-rose-600" role="alert">
              {deleteError}
            </p>
          )}
          {replyOpen && (
            <div className="mt-3">
              <AnswerComposer
                postId={postId}
                parentId={answer.id}
                onSubmitted={() => {
                  setReplyOpen(false)
                  onReply()
                }}
                onCancel={() => setReplyOpen(false)}
              />
            </div>
          )}
          {answer.children.length > 0 && (
            <div className="mt-2">
              {answer.children.map((child) => (
                <ThreadedAnswer
                  key={child.id}
                  answer={child}
                  postId={postId}
                  viewerCanAccept={viewerCanAccept}
                  onAccept={onAccept}
                  onReply={onReply}
                  onDeleted={onDeleted}
                  depth={depth + 1}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
