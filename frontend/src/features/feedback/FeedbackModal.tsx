import { useEffect, useRef, useState } from 'react'

import { useUIStore } from '../../stores/uiStore'
import { useFeedbackContact } from './useFeedbackContact'
import { useFeedbackSubmit, type FeedbackCategory } from './useFeedbackSubmit'

const CATEGORIES: { value: FeedbackCategory; label: string }[] = [
  { value: 'bug', label: 'Bug' },
  { value: 'idea', label: 'Idea' },
  { value: 'other', label: 'Something else' },
]

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: 'Bug',
  idea: 'Idea',
  other: 'Something else',
}

const MAX_MESSAGE_CHARS = 4_000

type FeedbackStatus = 'form' | 'submitting' | 'success' | 'error'

function mailtoHref(email: string, category: FeedbackCategory, message: string) {
  const subject = `[The Bench] ${CATEGORY_LABELS[category]} feedback`
  const body = `${message}\n\n—\nSent from The Bench`
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function FeedbackModal({
  open,
  route,
  onClose,
}: {
  open: boolean
  route: string
  onClose: () => void
}) {
  const workspaceMode = useUIStore((s) => s.workspaceMode)
  const submit = useFeedbackSubmit()
  // Resolved while the modal opens, so the address is already in hand if the
  // submit below fails — see the note in useFeedbackContact.
  const contactEmail = useFeedbackContact(open).data?.email ?? null
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState<FeedbackStatus>('form')
  const [errorMessage, setErrorMessage] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
    // Fresh mount each open (the parent renders conditionally), so initial
    // state is already clean. Focus the field so typing can start immediately.
    textareaRef.current?.focus()
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const trimmed = message.trim()

  function handleSubmit() {
    if (trimmed.length === 0 || submit.isPending) return
    setStatus('submitting')
    submit.mutate(
      {
        category,
        message: trimmed,
        context: { route, workspace_mode: workspaceMode },
      },
      {
        onSuccess: () => setStatus('success'),
        onError: (error: Error) => {
          setErrorMessage(error.message)
          setStatus('error')
        },
      },
    )
  }

  function handleDone() {
    setMessage('')
    setCategory('bug')
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close the feedback dialog"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-ink/40"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Give feedback"
        className="
          absolute left-1/2 top-[12vh] w-[min(460px,calc(100vw-2rem))] -translate-x-1/2
          overflow-hidden rounded-lg border border-ink/15 bg-bg
          shadow-[0_24px_64px_-24px_rgba(26,22,37,0.45)]
        "
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Give feedback
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-purple-50 hover:text-ink"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M2.5 2.5l7 7m0-7l-7 7"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {status === 'success' ? (
          <div className="flex flex-col gap-4 px-4 py-6">
            <p className="text-[13.5px] text-ink">Thanks — that's logged.</p>
            {contactEmail ? (
              <p className="text-[12.5px] text-muted">
                Want it in the inbox directly? Open a prefilled email.
              </p>
            ) : null}
            <div
              className={`flex items-center gap-2 ${contactEmail ? 'justify-between' : 'justify-end'}`}
            >
              {contactEmail ? (
                <a
                  href={mailtoHref(contactEmail, category, trimmed)}
                  className="rounded-md border border-ink/15 px-3 py-1.5 text-[13px] text-ink transition-colors hover:border-purple-300 hover:bg-purple-50"
                >
                  Email it too
                </a>
              ) : null}
              <button
                type="button"
                onClick={handleDone}
                className="rounded-md bg-ink px-3 py-1.5 text-[13px] text-bg transition-colors hover:bg-ink/85"
              >
                Done
              </button>
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="flex flex-col gap-4 px-4 py-6">
            <p className="text-[13.5px] text-ink">That didn't get stored just now.</p>
            <p className="text-[12.5px] text-muted">{errorMessage}</p>
            <div
              className={`flex items-center gap-2 ${contactEmail ? 'justify-between' : 'justify-end'}`}
            >
              {contactEmail ? (
                <a
                  href={mailtoHref(contactEmail, category, trimmed)}
                  className="rounded-md border border-ink/15 px-3 py-1.5 text-[13px] text-ink transition-colors hover:border-purple-300 hover:bg-purple-50"
                >
                  Email instead
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setStatus('form')}
                className="rounded-md bg-ink px-3 py-1.5 text-[13px] text-bg transition-colors hover:bg-ink/85"
              >
                Try again
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 px-4 py-4">
            <div>
              <div
                id="feedback-category-label"
                className="pb-1.5 font-display text-[10.5px] uppercase tracking-[0.12em] text-muted"
              >
                What is this about?
              </div>
              <div
                role="radiogroup"
                aria-labelledby="feedback-category-label"
                className="grid grid-cols-3 gap-1.5"
              >
                {CATEGORIES.map((option) => {
                  const active = option.value === category
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setCategory(option.value)}
                      className="
                        rounded-md border px-2 py-1.5 text-[12.5px] transition-colors
                        text-muted hover:bg-purple-50/60 hover:text-ink
                        data-[active=true]:border-ink data-[active=true]:bg-ink
                        data-[active=true]:text-bg data-[active=true]:hover:bg-ink
                        border-ink/15
                      "
                      data-active={active ? 'true' : 'false'}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="feedback-message"
                className="block pb-1.5 font-display text-[10.5px] uppercase tracking-[0.12em] text-muted"
              >
                Details
              </label>
              <textarea
                id="feedback-message"
                ref={textareaRef}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={MAX_MESSAGE_CHARS}
                rows={5}
                placeholder="What worked, what broke, what you expected instead…"
                className="
                  w-full resize-none rounded-md border border-ink/15 bg-bg px-3 py-2
                  text-[13px] text-ink placeholder:text-muted/70
                  focus:border-purple-300 focus:outline-none
                "
              />
              <div className="pt-1 text-right font-display text-[10.5px] tracking-[0.06em] text-muted">
                {message.length}/{MAX_MESSAGE_CHARS}
              </div>
            </div>

            <p className="text-[12px] text-muted">
              Stored with your account email and current page. Never paste confidential case
              material.
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-purple-50 hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={trimmed.length === 0 || status === 'submitting'}
                className="
                  rounded-md bg-ink px-3 py-1.5 text-[13px] text-bg transition-colors
                  hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-40
                "
              >
                {status === 'submitting' ? 'Sending…' : 'Send feedback'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
