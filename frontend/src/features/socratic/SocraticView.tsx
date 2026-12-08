import { useEffect, useState, type FormEvent } from 'react'
import { useSaveSocraticSession, useSocraticSession } from '../../api/hooks/useSocraticSession'
import { useSocraticTutor } from '../../api/hooks/useSocraticTutor'
import { useHistoryStore } from '../../stores/historyStore'
import type { SocraticExchange, SocraticFocus, SocraticSessionContent } from './types'
import { Checkbox } from '../../components/shared/Checkbox'

interface SocraticViewProps {
  id: string
}

const MAX_EXCHANGES = 6

const FOCUS_OPTIONS: { value: SocraticFocus; label: string; detail: string }[] = [
  { value: 'doctrine', label: 'Doctrine', detail: 'Rules, elements, and limits' },
  { value: 'application', label: 'Application', detail: 'Facts, analogies, and judgment' },
  {
    value: 'counterargument',
    label: 'Counterargument',
    detail: 'Assumptions, objections, and replies',
  },
]

export function SocraticView({ id }: SocraticViewProps) {
  const entry = useHistoryStore((state) => state.byMode.socratic.find((item) => item.id === id))
  const ensureDraft = useHistoryStore((state) => state.ensureDraft)
  const hydrationStatus = useHistoryStore((state) => state.hydrationStatus)
  const markStarted = useHistoryStore((state) => state.markStarted)
  const tutor = useSocraticTutor()
  const savedSession = useSocraticSession(id, entry?.started === true)
  const saveSession = useSaveSocraticSession(id)
  const [localContent, setLocalContent] = useState<SocraticSessionContent | null>(null)
  const [answer, setAnswer] = useState('')

  const savedContent = parseSocraticContent(savedSession.data?.content)
  const content = localContent ?? savedContent

  useEffect(() => {
    if (!entry && hydrationStatus === 'ready') ensureDraft('socratic', id)
  }, [ensureDraft, entry, hydrationStatus, id])

  async function startSession(topic: string, focus: SocraticFocus) {
    const reply = await tutor.mutateAsync({
      topic,
      focus,
      acknowledgedPolicy: true,
      exchanges: [],
    })
    const next: SocraticSessionContent = {
      kind: 'socratic',
      version: 1,
      topic,
      focus,
      exchanges: [],
      currentQuestion: reply.question,
      source: reply.source,
    }
    setLocalContent(next)
    markStarted('socratic', id, topic)
    void saveSession.mutateAsync(contentRecord(next)).catch(() => undefined)
  }

  async function submitAnswer() {
    if (!content?.currentQuestion || !answer.trim() || tutor.isPending) return
    const pendingExchange: SocraticExchange = {
      question: content.currentQuestion,
      answer: answer.trim(),
      feedback: null,
    }
    const requestExchanges = [...content.exchanges, pendingExchange]
    const reply = await tutor.mutateAsync({
      topic: content.topic,
      focus: content.focus,
      acknowledgedPolicy: true,
      exchanges: requestExchanges,
    })
    const completedExchange = { ...pendingExchange, feedback: reply.feedback }
    const completed = [...content.exchanges, completedExchange]
    const next: SocraticSessionContent = {
      ...content,
      exchanges: completed,
      currentQuestion: completed.length >= MAX_EXCHANGES ? null : reply.question,
      source: reply.source,
    }
    setLocalContent(next)
    setAnswer('')
    void saveSession.mutateAsync(contentRecord(next)).catch(() => undefined)
  }

  if (!entry && hydrationStatus !== 'ready') {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center text-muted">
        {hydrationStatus === 'error'
          ? 'Could not load your Socratic history. Refresh to try again.'
          : 'Loading your Socratic history…'}
      </div>
    )
  }

  if (!content) {
    return (
      <SocraticInitView
        initialTopic={entry?.query ?? ''}
        resuming={entry?.started === true}
        pending={tutor.isPending || savedSession.isLoading}
        error={tutor.isError ? tutor.error : null}
        onBegin={startSession}
      />
    )
  }

  return (
    <SocraticActiveView
      id={id}
      content={content}
      answer={answer}
      pending={tutor.isPending}
      error={tutor.isError ? tutor.error : null}
      onAnswerChange={setAnswer}
      onSubmit={submitAnswer}
    />
  )
}

function SocraticInitView({
  initialTopic,
  resuming,
  pending,
  error,
  onBegin,
}: {
  initialTopic: string
  resuming: boolean
  pending: boolean
  error: unknown
  onBegin: (topic: string, focus: SocraticFocus) => Promise<void>
}) {
  const [topic, setTopic] = useState(initialTopic)
  const [focus, setFocus] = useState<SocraticFocus>('doctrine')
  const [acknowledged, setAcknowledged] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = topic.trim()
    if (trimmed.length < 3 || !acknowledged || pending) return
    await onBegin(trimmed, focus)
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Classroom · Socratic Method
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">
          Test the rule by answering for it
        </h1>
        <SocraticRule />
        <p className="max-w-2xl text-[15px] leading-relaxed text-text">
          Name a legal proposition, doctrine, or fact pattern. The tutor will ask one question at a
          time, respond to your reasoning, and press on the assumptions beneath it.
        </p>
      </header>

      <form onSubmit={submit} className="flex flex-col gap-6">
        <label className="flex flex-col gap-2">
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Topic or proposition
          </span>
          <textarea
            aria-label="Topic or proposition"
            value={topic}
            onChange={(event) => setTopic(event.currentTarget.value)}
            rows={4}
            maxLength={500}
            placeholder="e.g. Whether purposeful availment supports specific personal jurisdiction…"
            className="resize-none rounded-lg border border-ink/20 bg-bg px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-muted focus:border-purple-400 focus:outline-none"
          />
        </label>

        <fieldset className="flex flex-col gap-3">
          <legend className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Line of inquiry
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {FOCUS_OPTIONS.map((option) => (
              <label
                key={option.value}
                className="has-[:checked]:border-purple-400 has-[:checked]:bg-purple-50 flex cursor-pointer flex-col gap-1 rounded-lg border border-ink/15 bg-bg px-4 py-3 transition-colors hover:border-purple-300"
              >
                <span className="flex items-center gap-2 text-[13.5px] text-ink">
                  <input
                    type="radio"
                    name="socratic-focus"
                    value={option.value}
                    checked={focus === option.value}
                    onChange={() => setFocus(option.value)}
                    className="accent-purple-700"
                  />
                  {option.label}
                </span>
                <span className="pl-5 text-[11.5px] leading-relaxed text-muted">
                  {option.detail}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[12.5px] leading-relaxed text-text">
          <Checkbox checked={acknowledged} onChange={setAcknowledged} className="mt-0.5" />
          <span>
            I will use only public, synthetic, or otherwise non-confidential material. This is an
            educational exercise, not legal advice.
          </span>
        </label>

        <div className="flex items-center justify-between gap-4 border-t border-ink/15 pt-6">
          <p className="text-[12.5px] text-muted">
            {resuming
              ? 'Resume with a fresh question from your saved topic.'
              : 'Six exchanges per exercise.'}
          </p>
          <button
            type="submit"
            disabled={topic.trim().length < 3 || !acknowledged || pending}
            className="rounded-[6px] bg-ink px-4 py-2 text-[13px] text-bg transition-colors hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-muted"
          >
            {pending ? 'Preparing…' : resuming ? 'Resume questioning' : 'Begin questioning'}
          </button>
        </div>
        {error !== null && error !== undefined && <ErrorMessage error={error} />}
      </form>
    </div>
  )
}

function SocraticActiveView({
  id,
  content,
  answer,
  pending,
  error,
  onAnswerChange,
  onSubmit,
}: {
  id: string
  content: SocraticSessionContent
  answer: string
  pending: boolean
  error: unknown
  onAnswerChange: (value: string) => void
  onSubmit: () => Promise<void>
}) {
  const complete = content.currentQuestion === null

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-7 py-10">
      <header className="flex flex-col gap-2 border-b border-ink/15 pb-5">
        <span className="font-display text-[12px] uppercase tracking-[0.14em] text-muted">
          The Bench Classroom · {content.focus} · #{id.slice(0, 8)}
        </span>
        <h1 className="font-display text-3xl leading-tight text-ink">{content.topic}</h1>
        <div className="flex items-center gap-3 text-[11.5px] text-muted">
          <span>
            {content.exchanges.length} of {MAX_EXCHANGES} exchanges
          </span>
          {content.source === 'fallback' && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800">
              Guided fallback · model unavailable
            </span>
          )}
        </div>
      </header>

      {content.exchanges.length > 0 && (
        <ol aria-label="Completed Socratic exchanges" className="flex flex-col gap-5">
          {content.exchanges.map((exchange, index) => (
            <li key={`${index}-${exchange.question}`} className="flex flex-col gap-3">
              <div className="rounded-lg border border-ink/15 bg-rail px-5 py-4">
                <p className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
                  The Bench · Question {index + 1}
                </p>
                <p className="mt-2 text-[15px] leading-relaxed text-ink">{exchange.question}</p>
              </div>
              <div className="ml-6 border-l-2 border-purple-200 pl-4">
                <p className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
                  Your answer
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-text">{exchange.answer}</p>
                {exchange.feedback && (
                  <p className="mt-3 rounded-md bg-purple-50 px-3 py-2 text-[13px] leading-relaxed text-text">
                    {exchange.feedback}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {complete ? (
        <section className="rounded-lg border border-purple-200 bg-purple-50 px-6 py-5">
          <p className="font-display text-[11px] uppercase tracking-[0.14em] text-purple-700">
            Exercise complete
          </p>
          <h2 className="mt-2 font-display text-2xl text-ink">
            Review the assumptions you revised
          </h2>
          <p className="mt-2 text-[14px] leading-relaxed text-text">
            Re-read your answers and note where the governing rule, decisive fact, or limiting
            principle changed over the course of the dialogue.
          </p>
        </section>
      ) : (
        <section aria-label="Current Socratic question" className="flex flex-col gap-4">
          <div className="rounded-lg border border-ink/20 bg-bg px-6 py-5 shadow-sm">
            <p className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
              The Bench · Question {content.exchanges.length + 1}
            </p>
            <h2 className="mt-2 font-display text-xl leading-relaxed text-ink">
              {content.currentQuestion}
            </h2>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void onSubmit()
            }}
            className="flex flex-col gap-3"
          >
            <label
              htmlFor="socratic-answer"
              className="font-display text-[11px] uppercase tracking-[0.14em] text-muted"
            >
              Your answer
            </label>
            <textarea
              id="socratic-answer"
              value={answer}
              onChange={(event) => onAnswerChange(event.currentTarget.value)}
              rows={5}
              maxLength={4_000}
              placeholder="State the rule, connect it to the facts, and expose your assumptions…"
              className="resize-none rounded-lg border border-ink/20 bg-bg px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-muted focus:border-purple-400 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-4">
              <span className="text-[11.5px] text-muted">
                Answer in your own words; citations are optional.
              </span>
              <button
                type="submit"
                disabled={!answer.trim() || pending}
                className="rounded-[6px] bg-ink px-4 py-2 text-[13px] text-bg transition-colors hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-muted"
              >
                {pending ? 'Considering…' : 'Submit answer'}
              </button>
            </div>
          </form>
        </section>
      )}
      {error !== null && error !== undefined && <ErrorMessage error={error} />}
    </div>
  )
}

function SocraticRule() {
  return (
    <span aria-hidden="true" className="my-1 flex items-center gap-3 text-ink/35">
      <span className="h-px flex-1 bg-ink/15" />
      <span className="font-display text-[12px] tracking-[0.35em]">Q · A · Q</span>
      <span className="h-px flex-1 bg-ink/15" />
    </span>
  )
}

function ErrorMessage({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-[12.5px] text-red-700">
      {error instanceof Error ? error.message : 'The Socratic tutor could not respond.'}
    </p>
  )
}

function contentRecord(content: SocraticSessionContent): Record<string, unknown> {
  return { ...content, exchanges: content.exchanges.map((exchange) => ({ ...exchange })) }
}

function parseSocraticContent(
  value: Record<string, unknown> | null | undefined,
): SocraticSessionContent | null {
  if (!value || value.kind !== 'socratic' || value.version !== 1) return null
  if (typeof value.topic !== 'string' || !isFocus(value.focus)) return null
  if (value.currentQuestion !== null && typeof value.currentQuestion !== 'string') return null
  if (value.source !== 'model' && value.source !== 'fallback') return null
  if (!Array.isArray(value.exchanges)) return null
  const exchanges: SocraticExchange[] = []
  for (const item of value.exchanges) {
    if (!isRecord(item)) return null
    if (typeof item.question !== 'string' || typeof item.answer !== 'string') return null
    if (item.feedback !== null && typeof item.feedback !== 'string') return null
    exchanges.push({ question: item.question, answer: item.answer, feedback: item.feedback })
  }
  return {
    kind: 'socratic',
    version: 1,
    topic: value.topic,
    focus: value.focus,
    exchanges,
    currentQuestion: value.currentQuestion,
    source: value.source,
  }
}

function isFocus(value: unknown): value is SocraticFocus {
  return value === 'doctrine' || value === 'application' || value === 'counterargument'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
