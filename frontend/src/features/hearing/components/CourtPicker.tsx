import { useId, useState } from 'react'
import { useCourtGuides } from '../../../api/hooks/useCourtGuides'
import { CourtGuideEditor } from './CourtGuideEditor'

interface CourtPickerProps {
  /** Court id, or undefined to use the guide's default. */
  value: string | undefined
  onChange: (courtId: string) => void
}

type Editing = { mode: 'edit' } | { mode: 'add' } | null

/**
 * Which court the argument is set in. Its decorum guide is what the
 * end-of-hearing evaluation scores Section 6 (opening, titles, the clock)
 * against. The shipped guide is an unreviewed draft, so counsel may keep
 * their own version of any court, or add a court; those edits are theirs alone.
 */
export function CourtPicker({ value, onChange }: CourtPickerProps) {
  const id = useId()
  const guides = useCourtGuides()
  const [editing, setEditing] = useState<Editing>(null)
  const courts = guides.data?.courts ?? []
  const defaultId = guides.data?.default
  // A deleted court of the user's own falls back to the default court.
  const selected =
    courts.find((court) => court.id === value) ?? courts.find((court) => court.id === defaultId)
  const canEdit = guides.data?.customizations_available !== false
  const customCount = courts.filter((court) => court.origin === 'custom').length
  const canAdd = canEdit && customCount < (guides.data?.max_custom_courts ?? 0)

  return (
    <div className="rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="hearing-eyebrow">
          Court
        </label>
        {selected && selected.origin !== 'default' ? (
          <span className="rounded-full bg-purple-50 px-2 py-0.5 font-display text-[11px] text-purple-700">
            Your version
          </span>
        ) : selected?.draft ? (
          <span className="rounded-full bg-warning-soft px-2 py-0.5 font-display text-[11px] text-warning-ink">
            Draft guide
          </span>
        ) : null}
      </div>
      <p className="hearing-body-secondary mt-1">
        Your end-of-hearing evaluation scores courtroom decorum against this court&rsquo;s protocol.
      </p>
      {guides.isError ? (
        <p className="hearing-body-secondary mt-2 text-muted">
          The court list could not be loaded. The evaluation will use the default court.
        </p>
      ) : (
        <select
          id={id}
          value={selected?.id ?? ''}
          disabled={courts.length === 0}
          onChange={(event) => onChange(event.target.value)}
          className="mt-3 w-full rounded-md border border-field-border bg-bg px-3 py-2 text-[14px] text-ink"
        >
          {courts.length === 0 ? <option value="">Loading courts…</option> : null}
          {courts.map((court) => (
            <option key={court.id} value={court.id}>
              {court.origin === 'default' ? court.name : `${court.name} (your version)`}
            </option>
          ))}
        </select>
      )}
      {selected ? (
        <dl className="mt-3 grid gap-1 text-[13px] leading-relaxed text-text sm:grid-cols-[9rem_1fr]">
          <dt className="text-muted">Opening</dt>
          <dd>{selected.salutation}</dd>
          <dt className="text-muted">Introductions</dt>
          <dd>{selected.introduction}</dd>
          <dt className="text-muted">The bench</dt>
          <dd>{selected.bench_title}</dd>
        </dl>
      ) : null}
      {selected && canEdit ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing({ mode: 'edit' })}
            className="rounded-md border border-ink/15 px-3 py-1.5 text-[13px] text-ink transition-colors hover:border-purple-300 hover:bg-purple-50"
          >
            Edit court rules
          </button>
          {canAdd ? (
            <button
              type="button"
              onClick={() => setEditing({ mode: 'add' })}
              className="rounded-md px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-purple-50 hover:text-ink"
            >
              Add a court
            </button>
          ) : null}
        </div>
      ) : null}
      {guides.data && !canEdit ? (
        <p className="hearing-body-secondary mt-2 text-muted">
          Your own court rules could not be loaded right now; this shows the default guide.
        </p>
      ) : null}
      {selected && editing ? (
        <CourtGuideEditor
          // Remount per court so the form starts from that court's text.
          key={`${editing.mode}:${selected.id}`}
          court={selected}
          adding={editing.mode === 'add'}
          onClose={() => setEditing(null)}
          onSaved={(courtId) => {
            setEditing(null)
            onChange(courtId)
          }}
          onReset={(courtId) => {
            setEditing(null)
            if (selected.origin === 'custom' && defaultId) onChange(defaultId)
            else onChange(courtId)
          }}
        />
      ) : null}
    </div>
  )
}
