import type { Source } from '../../../lib/sources'

export type ResearchSpan =
  | { kind: 'text'; text: string }
  | { kind: 'match'; text: string }
  | { kind: 'cite'; sourceId: string }

export interface ResearchResult {
  id: string
  caption: string
  jurisdiction: string
  year: number
  relevance: number
  passage: ResearchSpan[]
  reasoning: string
}

// ─── seed ──────────────────────────────────────────────────────────────────

function seedFrom(id: string): number {
  let h = 5381
  for (let i = 0; i < id.length; i++) {
    h = ((h * 33) ^ id.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

// ─── source pool ───────────────────────────────────────────────────────────

interface PoolSource {
  id: string
  citation: string
  court: string
  year: number
  pinpoint?: string
}

const SOURCE_POOL: readonly PoolSource[] = [
  {
    id: 's1',
    citation: 'Whitfield v. Hartwell, 412 F.3d 88',
    court: '2d Cir.',
    year: 2005,
    pinpoint: '412 F.3d at 94',
  },
  {
    id: 's2',
    citation: 'Doe v. Roe Industries, 540 U.S. 123',
    court: 'U.S. Supreme Court',
    year: 2004,
    pinpoint: '540 U.S. at 132',
  },
  {
    id: 's3',
    citation: 'In re Estate of Marin, 2022 NY Slip Op 30141',
    court: 'N.Y. Sur. Ct.',
    year: 2022,
    pinpoint: 'Slip op. at 7',
  },
  {
    id: 's4',
    citation: 'Rangel v. Continental Resources, 78 F.4th 612',
    court: '9th Cir.',
    year: 2023,
  },
  {
    id: 's5',
    citation: 'Halverson Trust v. State, 88 Cal.App.5th 411',
    court: 'Cal. Ct. App.',
    year: 2024,
    pinpoint: '88 Cal.App.5th at 419',
  },
  {
    id: 's6',
    citation: 'United States v. Briar Holdings, 615 F.Supp.3d 220',
    court: 'S.D.N.Y.',
    year: 2022,
    pinpoint: '615 F.Supp.3d at 235',
  },
  {
    id: 's7',
    citation: 'Patel v. Greenfield Capital, 31 F.4th 880',
    court: '5th Cir.',
    year: 2022,
  },
  {
    id: 's8',
    citation: 'Mercer v. Mercer Defense Corp, 71 N.E.3d 102',
    court: 'Mass.',
    year: 2017,
    pinpoint: '71 N.E.3d at 108',
  },
  {
    id: 's9',
    citation: 'Fed. R. Civ. P. 12(b)(6) advisory note',
    court: 'Fed. R. Civ. P.',
    year: 2007,
  },
]

/** Build the source bundle for the page. Markers are 1-indexed and stable
 *  per-id so passage `cite` refs and reasoning `{n}` refs resolve consistently. */
export function researchSourcesFor(id: string): Source[] {
  const count = 6 + (seedFrom(id) % 4)
  const offset = seedFrom(id) % SOURCE_POOL.length
  const out: Source[] = []
  for (let i = 0; i < count; i++) {
    const base = SOURCE_POOL[(offset + i) % SOURCE_POOL.length] as PoolSource
    out.push({ ...base, marker: i + 1 })
  }
  return out
}

// ─── results ───────────────────────────────────────────────────────────────

const CAPTIONS: readonly string[] = [
  'Whitfield v. Hartwell',
  'In re Estate of Marin',
  'Rangel v. Continental Resources',
  'Doe v. Roe Industries',
  'Halverson Trust v. State',
  'United States v. Briar Holdings',
  'Patel v. Greenfield Capital',
  'Mercer v. Mercer Defense',
]

const JURISDICTIONS: readonly { court: string; year: number }[] = [
  { court: 'S.D.N.Y.', year: 2022 },
  { court: '9th Cir.', year: 2024 },
  { court: 'Cal. Sup. Ct.', year: 2021 },
  { court: 'D. Mass.', year: 2023 },
  { court: '2d Cir.', year: 2020 },
  { court: 'N.D. Tex.', year: 2024 },
  { court: '1st Cir.', year: 2022 },
  { court: 'E.D. Pa.', year: 2023 },
]

type PassageBuilder = (query: string) => ResearchSpan[]

const PASSAGES: readonly PassageBuilder[] = [
  (q) => [
    { kind: 'text', text: 'The court considered whether ' },
    { kind: 'match', text: q },
    {
      kind: 'text',
      text: ' may proceed where the record contains only collateral evidence. The panel concluded that the heightened pleading standard ',
    },
    { kind: 'cite', sourceId: 's2' },
    {
      kind: 'text',
      text: ' applies, but does not foreclose alternative theories preserved in the trial record.',
    },
  ],
  (q) => [
    { kind: 'text', text: 'Plaintiffs contend that ' },
    { kind: 'match', text: q },
    {
      kind: 'text',
      text: ' constitutes a discrete cause of action under state common law. We agree, joining our sister circuits ',
    },
    { kind: 'cite', sourceId: 's4' },
    { kind: 'text', text: ' and reverse the dismissal.' },
  ],
  (q) => [
    { kind: 'text', text: 'On the question of ' },
    { kind: 'match', text: q },
    { kind: 'text', text: ', we hold that the doctrine survives codification ' },
    { kind: 'cite', sourceId: 's6' },
    { kind: 'text', text: ' so long as the elements are pleaded with particularity ' },
    { kind: 'cite', sourceId: 's9' },
    { kind: 'text', text: '.' },
  ],
  (q) => [
    { kind: 'text', text: 'Counsel framed ' },
    { kind: 'match', text: q },
    {
      kind: 'text',
      text: ' as a narrow procedural objection. The bench treated it as substantive and remanded for factual development consistent with ',
    },
    { kind: 'cite', sourceId: 's1' },
    { kind: 'text', text: '.' },
  ],
  (q) => [
    { kind: 'text', text: 'The Estate argued that ' },
    { kind: 'match', text: q },
    { kind: 'text', text: ' falls outside the limitations period as a matter of law ' },
    { kind: 'cite', sourceId: 's5' },
    {
      kind: 'text',
      text: '. The court disagreed, finding the period tolled while the underlying dispute was pending in arbitration.',
    },
  ],
  (q) => [
    { kind: 'text', text: 'The defense urged the court to adopt a categorical bar against ' },
    { kind: 'match', text: q },
    { kind: 'text', text: '. We decline. The doctrine articulated in ' },
    { kind: 'cite', sourceId: 's8' },
    {
      kind: 'text',
      text: ' supplies an adequate remedy without the structural costs the defense fears.',
    },
  ],
]

const REASONINGS: readonly string[] = [
  'The panel applied the standard from {1} and concluded the lower court erred in granting the motion. The opinion expressly distinguishes {2}, which the appellee had relied on heavily.',
  'Following {3}, the court held that the limitations defense was waivable and that the claim had been effectively preserved. A concurrence questioned the reach of {4} but did not dispute the result.',
  'The court rejected the categorical rule urged by the defense, instead adopting the multi-factor approach detailed in {5}. The dissent would have applied the bright-line test from {6}.',
  'Although {1} appeared to compel the opposite result, the panel distinguished it on procedural posture and remanded for development of the record.',
  'The decision builds on {2} and harmonizes a circuit split that had persisted since {3}. Practitioners should expect briefing to address the new factors directly.',
]

export function researchResultsFor(id: string, query: string): ResearchResult[] {
  const base = seedFrom(id)
  const count = 3 + (base % 3)
  const results: ResearchResult[] = []
  for (let i = 0; i < count; i++) {
    const caption = CAPTIONS[(base + i * 3) % CAPTIONS.length] as string
    const j = JURISDICTIONS[(base + i * 5) % JURISDICTIONS.length] as {
      court: string
      year: number
    }
    const passageFn = PASSAGES[(base + i * 7) % PASSAGES.length] as PassageBuilder
    const reasoning = REASONINGS[(base + i * 11) % REASONINGS.length] as string
    const relevance = 60 + ((base + i * 13) % 36)
    results.push({
      id: `rr${i + 1}`,
      caption,
      jurisdiction: j.court,
      year: j.year,
      relevance,
      passage: passageFn(query),
      reasoning,
    })
  }
  return results
}
