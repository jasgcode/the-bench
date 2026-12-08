import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { z } from 'zod'
import {
  useAddCourtGuide,
  useResetCourtGuide,
  useSaveCourtGuide,
  type CourtGuide,
  type CourtGuideFields,
} from '../../../api/hooks/useCourtGuides'

// Mirrors CourtGuideFields in services/court_guide_overrides.py. The server
// validates again; these limits only spare a round trip.
const line = (max: number) =>
  z.string().trim().min(1, 'Required').max(max, `At most ${max} characters`)
const lines = (count: number, max: number) =>
  z
    .string()
    .transform((value) =>
      value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(
      z
        .array(z.string().max(max, `Each line at most ${max} characters`))
        .max(count, `At most ${count} lines`),
    )

const schema = z.object({
  name: line(120),
  introduce: z.enum(['do_not', 'required', 'customary']),
  salutation: line(300),
  introduction: line(800),
  rebuttal: line(800),
  bench_title: line(400),
  presiding: line(400),
  avoid: lines(12, 200),
  clock: line(800),
  rebuttal_conduct: z.string().trim().max(800, 'At most 800 characters'),
  sources: lines(8, 300),
})

type FormInput = z.input<typeof schema>

const INTRODUCE_LABELS: Record<CourtGuideFields['introduce'], string> = {
  do_not: 'Counsel must not introduce themself',
  required: 'Counsel must give their name and party',
  customary: 'Customary, but not required',
}

function toForm(court: CourtGuide): FormInput {
  return {
    name: court.name,
    introduce: court.introduce,
    salutation: court.salutation,
    introduction: court.introduction,
    rebuttal: court.rebuttal,
    bench_title: court.bench_title,
    presiding: court.presiding,
    avoid: court.avoid.join('\n'),
    clock: court.clock,
    rebuttal_conduct: court.rebuttal_conduct,
    sources: court.sources.join('\n'),
  }
}

interface CourtGuideEditorProps {
  /** The court to edit, prefilled from the default or the user's version. */
  court: CourtGuide
  /** True to add a new court of the user's own, starting from `court`'s text. */
  adding?: boolean
  onClose: () => void
  /** Called with the saved court's id (a new id when adding). */
  onSaved: (courtId: string) => void
  /** Called after a reset (shipped court) or delete (the user's own court). */
  onReset: (courtId: string) => void
}

export function CourtGuideEditor({
  court,
  adding = false,
  onClose,
  onSaved,
  onReset,
}: CourtGuideEditorProps) {
  const formId = useId()
  const save = useSaveCourtGuide()
  const add = useAddCourtGuide()
  const reset = useResetCourtGuide()
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, CourtGuideFields>({
    resolver: zodResolver(schema),
    defaultValues: adding ? { ...toForm(court), name: '' } : toForm(court),
  })

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  const busy = isSubmitting || save.isPending || add.isPending || reset.isPending
  const resettable = !adding && court.origin !== 'default'

  async function onSubmit(fields: CourtGuideFields) {
    setFailure(null)
    try {
      const saved = adding
        ? await add.mutateAsync(fields)
        : await save.mutateAsync({ courtId: court.id, fields })
      onSaved(saved.id)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Your court rules were not saved.')
    }
  }

  async function onResetClick() {
    setFailure(null)
    try {
      await reset.mutateAsync(court.id)
      onReset(court.id)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'The court rules were not reset.')
    }
  }

  const title = adding ? 'Add a court' : 'Edit court rules'

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close the court rules editor"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-ink/40"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="
          absolute left-1/2 top-[6vh] flex max-h-[88vh] w-[min(640px,calc(100vw-2rem))]
          -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-ink/15 bg-bg
          shadow-[0_24px_64px_-24px_rgba(26,22,37,0.45)]
        "
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            {title}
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

        <form
          id={formId}
          onSubmit={(event) => void handleSubmit(onSubmit)(event)}
          className="flex flex-col gap-4 overflow-y-auto px-4 py-4"
        >
          <p className="rounded-md bg-warning-soft px-3 py-2 text-[12.5px] leading-relaxed text-warning-ink">
            The built-in court guides are an AI-written draft that no lawyer has reviewed yet. Check
            them against the court&rsquo;s own rules. Your version is used only for your hearings,
            and scores Section 6 (courtroom decorum) from the next hearing you start.
          </p>
          {adding ? (
            <p className="text-[12.5px] text-muted">
              Starting from the rules for {court.name}. Change what differs in your court.
            </p>
          ) : null}

          <Field id={`${formId}-name`} label="Court name" error={errors.name?.message}>
            <input
              id={`${formId}-name`}
              {...register('name')}
              placeholder="e.g. U.S. Court of Appeals for the Ninth Circuit"
              className={inputClass}
            />
          </Field>
          <Field
            id={`${formId}-introduce`}
            label="Introducing yourself (scored in code for row 6.1)"
            error={errors.introduce?.message}
          >
            <select id={`${formId}-introduce`} {...register('introduce')} className={inputClass}>
              {Object.entries(INTRODUCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id={`${formId}-salutation`}
            label="Opening salutation, word for word"
            error={errors.salutation?.message}
          >
            <input id={`${formId}-salutation`} {...register('salutation')} className={inputClass} />
          </Field>
          <TextField
            id={`${formId}-introduction`}
            label="What to say (or not) about who you are"
            error={errors.introduction?.message}
            register={register('introduction')}
          />
          <TextField
            id={`${formId}-rebuttal`}
            label="Reserving rebuttal time"
            error={errors.rebuttal?.message}
            register={register('rebuttal')}
          />
          <TextField
            id={`${formId}-bench`}
            label="Addressing a member of the bench"
            error={errors.bench_title?.message}
            register={register('bench_title')}
            rows={2}
          />
          <TextField
            id={`${formId}-presiding`}
            label="Addressing the presiding member"
            error={errors.presiding?.message}
            register={register('presiding')}
            rows={2}
          />
          <TextField
            id={`${formId}-avoid`}
            label="Wrong in this court (one per line, up to 12)"
            error={errors.avoid?.message}
            register={register('avoid')}
          />
          <TextField
            id={`${formId}-clock`}
            label="When time runs out"
            error={errors.clock?.message}
            register={register('clock')}
          />
          <TextField
            id={`${formId}-rebuttal-conduct`}
            label="Rebuttal itself (optional)"
            error={errors.rebuttal_conduct?.message}
            register={register('rebuttal_conduct')}
          />
          <TextField
            id={`${formId}-sources`}
            label="Sources or notes (one per line, up to 8)"
            error={errors.sources?.message}
            register={register('sources')}
          />
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
          {failure ? (
            <p role="alert" className="basis-full text-[12.5px] text-danger">
              {failure}
            </p>
          ) : null}
          <div>
            {resettable ? (
              <button
                type="button"
                onClick={() => void onResetClick()}
                disabled={busy}
                className="rounded-md px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-purple-50 hover:text-ink disabled:opacity-40"
              >
                {court.origin === 'custom' ? 'Delete this court' : 'Reset to default'}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-purple-50 hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={busy}
              className="rounded-md bg-ink px-3 py-1.5 text-[13px] text-bg transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? 'Saving…' : adding ? 'Add court' : 'Save my version'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const inputClass =
  'w-full rounded-md border border-field-border bg-bg px-3 py-2 text-[13.5px] text-ink focus:border-purple-300 focus:outline-none'

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string
  label: string
  error: string | undefined
  children: ReactNode
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block pb-1.5 font-display text-[10.5px] uppercase tracking-[0.12em] text-muted"
      >
        {label}
      </label>
      {children}
      {error ? <p className="pt-1 text-[12px] text-danger">{error}</p> : null}
    </div>
  )
}

function TextField({
  id,
  label,
  error,
  register,
  rows = 3,
}: {
  id: string
  label: string
  error: string | undefined
  register: UseFormRegisterReturn
  rows?: number
}) {
  return (
    <Field id={id} label={label} error={error}>
      <textarea id={id} rows={rows} {...register} className={`${inputClass} resize-y`} />
    </Field>
  )
}
