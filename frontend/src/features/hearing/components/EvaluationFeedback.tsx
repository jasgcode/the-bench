/* The rubric's five-part feedback, in the rubric's order: two strengths, two
 * priorities, decorum fixes, red flags, one drill. An empty part says so
 * rather than disappearing, so the student sees that nothing was found. */

import type { HearingEvaluation } from '../evaluation'
import { Quote } from './EvaluationScoreSheet'

export function EvaluationFeedback({ evaluation }: { evaluation: HearingEvaluation }) {
  const { strengths, priorities, decorumFixes, drill } = evaluation.feedback
  return (
    <ol className="flex flex-col gap-6">
      <Part number={1} title="Two strengths">
        {strengths.length === 0 ? (
          <Empty>No strength could be tied to a moment in the transcript.</Empty>
        ) : (
          strengths.map((item, index) => (
            <Item key={index}>
              <Quote moment={item} />
              <p>{item.why}</p>
            </Item>
          ))
        )}
      </Part>

      <Part number={2} title="Two priorities">
        {priorities.length === 0 ? (
          <Empty>No priority was tied to a moment in the transcript.</Empty>
        ) : (
          priorities.map((item, index) => (
            <Item key={index}>
              <Quote moment={item} />
              <p>
                <span className="font-medium text-ink">What was missing: </span>
                {item.missing}
              </p>
              <p>
                <span className="font-medium text-ink">A better answer: </span>
                {item.betterAnswer}
              </p>
            </Item>
          ))
        )}
      </Part>

      <Part number={3} title="Decorum fixes">
        {decorumFixes.length === 0 ? (
          <Empty>Nothing to fix in Section 6.</Empty>
        ) : (
          decorumFixes.map((item, index) => (
            <Item key={index}>
              <p className="font-display text-[11px] uppercase tracking-[0.1em] text-muted">
                Row {item.row}
              </p>
              <Quote moment={item} />
              <p>
                <span className="font-medium text-ink">In {evaluation.court.name}: </span>
                {item.fix}
              </p>
            </Item>
          ))
        )}
      </Part>

      <Part number={4} title="Red flags">
        {evaluation.redFlags.length === 0 ? (
          <Empty>No red flags.</Empty>
        ) : (
          evaluation.redFlags.map((flag, index) => (
            <Item key={index}>
              <p className="font-medium text-danger">
                {flag.text} (row {flag.row})
              </p>
              <Quote moment={flag} />
              {flag.note ? <p className="text-muted">{flag.note}</p> : null}
            </Item>
          ))
        )}
      </Part>

      <Part number={5} title="One drill for next round">
        {drill ? (
          <Item>
            {drill.prepare ? (
              <p>
                <span className="font-medium text-ink">Prepare: </span>
                {drill.prepare}
              </p>
            ) : null}
            {drill.practice ? (
              <p>
                <span className="font-medium text-ink">Practice: </span>
                {drill.practice}
              </p>
            ) : null}
          </Item>
        ) : (
          <Empty>No drill was suggested.</Empty>
        )}
      </Part>
    </ol>
  )
}

function Part({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <li>
      <h3 className="font-display text-[17px] text-ink">
        {number}. {title}
      </h3>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </li>
  )
}

function Item({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-2 text-[14px] leading-relaxed text-text">{children}</div>
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted">{children}</p>
}
