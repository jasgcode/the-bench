import { useId, useState } from 'react'
import {
  chooseOption,
  matchingBenchId,
  sectionTitle,
  type BenchTimers,
  type JudgeInstructionCatalog,
  type JudgeSetting,
  type JudgeSettingValues,
} from '../benchSettings'
import { DisclosureIcon } from '../../../components/shared/icons'

export interface BenchSettingsProps {
  catalog: JudgeInstructionCatalog
  /** The current choice for every setting, bound ones included. */
  values: JudgeSettingValues
  /** Shown when a timer holds a value none of its setting's options stand for. */
  timers: BenchTimers
  onSettingChange: (settingId: string, optionIds: string[]) => void
  onBenchSelect: (benchId: string) => void
}

/**
 * Judge instructions: pick a named bench, then tune it.
 *
 * A named bench sets every option at once. The starred settings sit under it
 * for adjustment and the rest wait behind "More settings", so a student who
 * only wants "Beginner" never has to read nineteen pickers.
 */
export function BenchSettings({
  catalog,
  values,
  timers,
  onSettingChange,
  onBenchSelect,
}: BenchSettingsProps) {
  const moreId = useId()
  const benchLabelId = useId()
  const [moreOpen, setMoreOpen] = useState(false)
  const activeBenchId = matchingBenchId(catalog, values)
  const activeBench = catalog.benches.find((bench) => bench.id === activeBenchId)
  const starred = catalog.settings.filter((setting) => setting.starred)
  const rest = catalog.settings.filter((setting) => !setting.starred)
  const restBySection = catalog.sections
    .map((section) => ({
      section,
      settings: rest.filter((setting) => setting.section === section),
    }))
    .filter((group) => group.settings.length > 0)

  return (
    <div className="overflow-hidden rounded-lg border border-ink/20 bg-bg shadow-sm">
      <div className="flex items-center justify-between border-b border-ink/10 bg-rail/40 px-4 py-2.5">
        <span className="hearing-eyebrow">Judge instructions</span>
        <span className="hearing-caption">{activeBench ? activeBench.label : 'Custom bench'}</span>
      </div>

      <div className="px-4 py-3">
        <p className="hearing-label" id={benchLabelId}>
          Start from a bench
        </p>
        <div
          role="radiogroup"
          aria-labelledby={benchLabelId}
          className="mt-2 flex flex-wrap gap-1.5"
        >
          {catalog.benches.map((bench) => (
            <button
              key={bench.id}
              type="button"
              role="radio"
              aria-checked={bench.id === activeBenchId}
              data-active={bench.id === activeBenchId ? 'true' : 'false'}
              title={bench.description}
              onClick={() => onBenchSelect(bench.id)}
              className={OPTION_CLASS}
            >
              {bench.label}
            </button>
          ))}
        </div>
        <p className="hearing-caption mt-2">
          {activeBench
            ? activeBench.description
            : 'Your own mix. Pick a bench above to reset every setting to it.'}
        </p>
      </div>

      <div className="flex flex-col gap-4 border-t border-ink/10 px-4 py-4">
        {starred.map((setting) => (
          <SettingPicker
            key={setting.id}
            setting={setting}
            chosen={values[setting.id] ?? []}
            timers={timers}
            onChange={onSettingChange}
          />
        ))}
      </div>

      <button
        type="button"
        aria-expanded={moreOpen}
        aria-controls={moreId}
        onClick={() => setMoreOpen((open) => !open)}
        className="
          flex w-full items-center gap-3 border-t border-ink/10 bg-rail/40 px-4 py-2.5 text-left
          transition-colors hover:bg-rail/60
        "
      >
        <span className="hearing-eyebrow flex-1">More settings</span>
        <span className="hearing-caption">{rest.length} more</span>
        <span
          data-open={moreOpen ? 'true' : 'false'}
          className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
        >
          <DisclosureIcon />
        </span>
      </button>

      {moreOpen ? (
        <div id={moreId} className="flex flex-col gap-5 border-t border-ink/10 px-4 py-4">
          {restBySection.map((group) => (
            <div key={group.section} className="flex flex-col gap-4">
              <p className="hearing-eyebrow">{sectionTitle(group.section)}</p>
              {group.settings.map((setting) => (
                <SettingPicker
                  key={setting.id}
                  setting={setting}
                  chosen={values[setting.id] ?? []}
                  timers={timers}
                  onChange={onSettingChange}
                />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function SettingPicker({
  setting,
  chosen,
  timers,
  onChange,
}: {
  setting: JudgeSetting
  chosen: string[]
  timers: BenchTimers
  onChange: (settingId: string, optionIds: string[]) => void
}) {
  const labelId = useId()
  const multi = setting.kind === 'multi'
  const picked = setting.options.filter((option) => chosen.includes(option.id))
  const customSeconds =
    setting.binds && picked.length === 0
      ? setting.binds === 'opening_block'
        ? timers.openingBlockSec
        : timers.interruptionDelaySec
      : null

  return (
    <div>
      <p className="hearing-label" id={labelId}>
        {setting.title}
      </p>
      <p className="hearing-body-secondary mt-0.5">{setting.description}</p>
      <div
        role={multi ? 'group' : 'radiogroup'}
        aria-labelledby={labelId}
        className="mt-2 flex flex-wrap gap-1.5"
      >
        {setting.options.map((option) => {
          const active = chosen.includes(option.id)
          return (
            <button
              key={option.id}
              type="button"
              {...(multi
                ? { 'aria-pressed': active }
                : { role: 'radio' as const, 'aria-checked': active })}
              data-active={active ? 'true' : 'false'}
              title={option.description}
              onClick={() => onChange(setting.id, chooseOption(setting, chosen, option.id))}
              className={OPTION_CLASS}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      {customSeconds !== null ? (
        <p className="hearing-caption mt-2">
          Set by hand to {customSeconds} seconds under Plan the session. Pick an option to replace
          it.
        </p>
      ) : (
        picked.map((option) => (
          <p key={option.id} className="hearing-caption mt-2">
            {multi ? `${option.label}. ` : ''}
            {option.description}
          </p>
        ))
      )}
    </div>
  )
}

const OPTION_CLASS = `
  hearing-caption rounded-full border border-border px-2.5 py-1 text-muted transition-colors
  hover:border-purple-300 hover:bg-purple-50 hover:text-ink
  data-[active=true]:border-purple-700 data-[active=true]:bg-purple-50 data-[active=true]:text-ink
  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700
`
