import { useId, useState, type ChangeEvent, type DragEvent } from 'react'
import { SetupStepHeader } from './SetupStepHeader'
import { Checkbox } from '../../../components/shared/Checkbox'

import type { UserRole } from '../types'
import { AiGeneratedBadge } from './AiGeneratedBadge'

interface BriefsSectionProps {
  plaintiff: File | null
  defense: File | null
  onPlaintiff: (value: File | null) => void
  onDefense: (value: File | null) => void
  includeBriefAnalysis: boolean
  onIncludeBriefAnalysisChange: (value: boolean) => void
  generateOpposingBrief: boolean
  onGenerateOpposingBriefChange: (value: boolean) => void
  userRole: UserRole
  onUserRoleChange: (value: UserRole) => void
}

const ROLE_LABEL: Record<UserRole, string> = { appellant: 'Appellant', appellee: 'Appellee' }

export function BriefsSection({
  plaintiff,
  defense,
  onPlaintiff,
  onDefense,
  includeBriefAnalysis,
  onIncludeBriefAnalysisChange,
  generateOpposingBrief,
  onGenerateOpposingBriefChange,
  userRole,
  onUserRoleChange,
}: BriefsSectionProps) {
  const roleGroupId = useId()
  // Plaintiff is the appellant's slot throughout the hearing.
  const ownIsPlaintiff = userRole === 'appellant'
  const otherRole: UserRole = ownIsPlaintiff ? 'appellee' : 'appellant'
  const ownBrief = ownIsPlaintiff ? plaintiff : defense
  const summary = generateOpposingBrief
    ? `${ownBrief ? 1 : 0} of 1 · other side drafted`
    : `${(plaintiff ? 1 : 0) + (defense ? 1 : 0)} of 2`

  return (
    <section className="flex flex-col gap-3">
      <SetupStepHeader step="1" title="Add the briefs" summary={summary} />
      <label className="flex items-center justify-between gap-4 rounded-lg border border-border bg-bg px-4 py-3">
        <span className="flex flex-col gap-0.5">
          <span className="hearing-label font-display">
            I only have my brief — generate the other side&apos;s
          </span>
          <span className="hearing-caption">
            The Bench drafts a responsive brief for the opposing party from yours. It is
            AI-generated and is used for this practice hearing only.
          </span>
        </span>
        <Checkbox checked={generateOpposingBrief} onChange={onGenerateOpposingBriefChange} />
      </label>

      {generateOpposingBrief ? (
        <>
          {/* The role decides which side gets drafted, and the session plan
              that also holds it is folded by default. Same state, so the two
              controls cannot disagree. */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="hearing-label" id={roleGroupId}>
              You argue for
            </span>
            <div role="radiogroup" aria-labelledby={roleGroupId} className="flex gap-1.5">
              {(['appellant', 'appellee'] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  role="radio"
                  aria-checked={role === userRole}
                  data-active={role === userRole ? 'true' : 'false'}
                  onClick={() => onUserRoleChange(role)}
                  className="
                    hearing-caption rounded-full border border-border px-3 py-1.5 text-muted
                    transition-colors hover:bg-rail/50
                    data-[active=true]:border-ink data-[active=true]:bg-ink data-[active=true]:text-bg
                  "
                >
                  {ROLE_LABEL[role]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <BriefDropzone
              label={`Your brief · ${ROLE_LABEL[userRole]}`}
              value={ownBrief}
              onChange={ownIsPlaintiff ? onPlaintiff : onDefense}
            />
            <GeneratedBriefSlot role={otherRole} />
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <BriefDropzone label="Appellant's brief" value={plaintiff} onChange={onPlaintiff} />
          <BriefDropzone label="Appellee's brief" value={defense} onChange={onDefense} />
        </div>
      )}
      <label className="flex items-center justify-between gap-4 rounded-lg border border-border bg-bg px-4 py-3">
        <span className="flex flex-col gap-0.5">
          <span className="hearing-label font-display">Brief analysis</span>
          <span className="hearing-caption">
            Show what the bench took from each brief before argument begins.
          </span>
        </span>
        <Checkbox checked={includeBriefAnalysis} onChange={onIncludeBriefAnalysisChange} />
      </label>
    </section>
  )
}

/** Holds the place of the brief The Bench will write, in the dropzone's shape. */
function GeneratedBriefSlot({ role }: { role: UserRole }) {
  return (
    <div className="flex min-h-[152px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-purple-500/40 bg-purple-50/30 p-5 text-center">
      <span className="hearing-eyebrow">{ROLE_LABEL[role]}&apos;s brief</span>
      <AiGeneratedBadge />
      <span className="hearing-caption max-w-[30ch]">
        Drafted from your brief when you read the record. You can read and download it before
        argument.
      </span>
    </div>
  )
}

function BriefDropzone({
  label,
  value,
  onChange,
}: {
  label: string
  value: File | null
  onChange: (value: File | null) => void
}) {
  const inputId = useId()
  const errorId = useId()
  const [error, setError] = useState('')

  function selectFile(file: File | undefined) {
    if (!file) return
    if (!hasSupportedBriefExtension(file.name)) {
      setError(
        value
          ? `Choose a PDF, DOC, or DOCX file. Keeping ${value.name}.`
          : 'Choose a PDF, DOC, or DOCX file.',
      )
      return
    }
    setError('')
    onChange(file)
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0])
    event.target.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    selectFile(event.dataTransfer.files[0])
  }

  return (
    <div
      data-filled={value ? 'true' : 'false'}
      data-invalid={error ? 'true' : 'false'}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
      className="
        group/brief relative flex min-h-[152px] flex-col items-center justify-center gap-2
        rounded-lg border-2 border-dashed border-ink/20 bg-bg/50 p-5 text-center
        transition-colors
        hover:border-purple-500 hover:bg-purple-50/40
        data-[filled=true]:border-purple-500 data-[filled=true]:bg-purple-50/60
        data-[invalid=true]:border-danger data-[invalid=true]:bg-danger-soft
      "
    >
      <label htmlFor={inputId} className="absolute inset-0 cursor-pointer rounded-lg" />
      <input
        id={inputId}
        type="file"
        accept=".pdf,.doc,.docx"
        aria-describedby={error ? errorId : undefined}
        onChange={handleFile}
        className="hidden"
      />

      <UploadIcon />
      <div className="hearing-eyebrow">{label}</div>
      {error ? (
        <div id={errorId} role="alert" className="hearing-caption text-danger">
          {error}
        </div>
      ) : value ? (
        <div className="flex max-w-full items-center gap-2">
          <span className="truncate font-mono text-sm text-purple-800">{value.name}</span>
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onChange(null)
            }}
            aria-label={`Remove ${label}`}
            className="relative z-10 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted hover:bg-purple-50 hover:text-ink"
          >
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
              <path
                d="M2 2l5 5M7 2l-5 5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      ) : (
        <div className="hearing-caption">PDF, DOC, or DOCX · drag or click</div>
      )}
    </div>
  )
}

function UploadIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="text-ink/70">
      <path
        d="M12 4v11M7 9l5-5 5 5M5 18h14M5 21h14"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function hasSupportedBriefExtension(filename: string): boolean {
  return /\.(pdf|doc|docx)$/i.test(filename)
}
