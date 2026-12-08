import type { AgendaItem } from '../types'

interface AgendaPanelProps {
  agenda: AgendaItem[]
  caseSummary: string
}

export function AgendaPanel({ agenda, caseSummary }: AgendaPanelProps) {
  const completed = agenda.filter((a) => a.status === 'done').length

  return (
    <section aria-label="Agenda" className="rounded-lg border border-border bg-bg">
      <header className="flex items-baseline justify-between border-b border-border px-5 py-3">
        <span className="hearing-eyebrow">Agenda</span>
        <span className="hearing-caption font-display tracking-[0.04em]">
          {agenda.length > 0 ? `${completed} of ${agenda.length}` : 'Waiting'}
        </span>
      </header>

      {caseSummary && (
        <div className="hearing-body-secondary border-b border-border px-5 py-4">{caseSummary}</div>
      )}

      {agenda.length > 0 ? (
        <ol className="flex flex-col py-2">
          {agenda.map((item, i) => (
            <li key={item.id}>
              <AgendaRow index={i + 1} item={item} />
            </li>
          ))}
        </ol>
      ) : (
        <div className="hearing-body-secondary px-5 py-5 text-muted">
          The bench is preparing the order of argument. It will appear here shortly.
        </div>
      )}
    </section>
  )
}

function AgendaRow({ index, item }: { index: number; item: AgendaItem }) {
  return (
    <div
      data-status={item.status}
      className="
        group/agenda flex items-start gap-3 px-5 py-2 hearing-body-secondary
        data-[status=active]:text-ink data-[status=done]:text-muted
      "
    >
      <span
        aria-hidden="true"
        className="
          mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center
          rounded-full border border-border bg-bg
          group-data-[status=done]/agenda:border-purple-300
          group-data-[status=done]/agenda:bg-purple-50
          group-data-[status=active]/agenda:border-purple-500
          group-data-[status=active]/agenda:bg-purple-500
        "
      >
        {item.status === 'done' ? (
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            aria-hidden="true"
            className="text-purple-800"
          >
            <path
              d="M2.5 5.5l2 2 3.5-4"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : item.status === 'active' ? (
          <span className="block h-1.5 w-1.5 rounded-full bg-bg" />
        ) : (
          <span className="hearing-caption font-display tracking-[0.04em]">{index}</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate group-data-[status=done]/agenda:line-through group-data-[status=done]/agenda:decoration-muted/40">
          {item.label}
        </span>
        {item.description && (
          <span className="hearing-caption mt-0.5 block">{item.description}</span>
        )}
      </span>
      {item.status === 'active' && <span className="hearing-badge text-purple-800">Now</span>}
    </div>
  )
}
