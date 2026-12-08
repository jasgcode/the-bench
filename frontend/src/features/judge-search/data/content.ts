import type { Source } from '../../../lib/sources'

export interface Tendency {
  label: string
  weight: number
  note: string
}

export interface JudgeRuling {
  id: string
  caption: string
  year: number
  outcome: string
}

export interface RelatedJudge {
  id: string
  name: string
  court: string
  initials: string
  similarity: number
  reason: string
}

export interface JudgeDossier {
  name: string
  court: string
  initials: string
  appointed: string
  tenureYears: number
  tendencies: Tendency[]
  recentRulings: JudgeRuling[]
  bio: string
  sources: Source[]
  related: RelatedJudge[]
}

// ─── seed ──────────────────────────────────────────────────────────────────

function seedFrom(id: string): number {
  let h = 5381
  for (let i = 0; i < id.length; i++) {
    h = ((h * 33) ^ id.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

// ─── primary judges ────────────────────────────────────────────────────────

interface JudgeBlueprint {
  name: string
  court: string
  initials: string
  appointed: string
  tenureYears: number
  tendencies: Tendency[]
  recentRulings: JudgeRuling[]
  bio: string
}

const JUDGES: readonly JudgeBlueprint[] = [
  {
    name: 'Hon. Maria Velasquez',
    court: 'S.D.N.Y., Civil',
    initials: 'MV',
    appointed: '2014',
    tenureYears: 12,
    tendencies: [
      { label: 'Procedural rigor', weight: 82, note: 'Strict on Rule 12 deadlines.' },
      { label: 'Tolerance for novel theories', weight: 41, note: 'Wants citation chains to root.' },
      {
        label: 'Willingness to dismiss',
        weight: 64,
        note: 'Grants 12(b)(6) above district median.',
      },
      { label: 'Settlement encouragement', weight: 58, note: 'Refers to magistrate early.' },
    ],
    recentRulings: [
      {
        id: 'r1',
        caption: 'In re Aurora Construction MDL',
        year: 2024,
        outcome: 'Granted partial summary judgment for plaintiffs',
      },
      {
        id: 'r2',
        caption: 'Marin Estate v. Halverson',
        year: 2023,
        outcome: 'Denied motion to dismiss with leave to amend',
      },
      {
        id: 'r3',
        caption: 'Briar Holdings v. Patel',
        year: 2023,
        outcome: "Granted defendants' Daubert challenge in part",
      },
    ],
    bio: 'Velasquez took the bench in 2014 after a decade in commercial litigation. Her opinions are noted for tight procedural framing {1} and a tendency to redirect rhetorical detours back to the operative facts {2}. Practitioners describe oral argument as crisp and unforgiving of unsupported propositions {3}.',
  },
  {
    name: 'Hon. Daniel Okonkwo',
    court: '9th Cir., Appellate',
    initials: 'DO',
    appointed: '2009',
    tenureYears: 17,
    tendencies: [
      { label: 'Procedural rigor', weight: 71, note: 'Reads briefs in their entirety.' },
      { label: 'Tolerance for novel theories', weight: 67, note: 'Open to creative framings.' },
      { label: 'Deference to administrative agencies', weight: 78, note: 'Chevron-friendly.' },
      { label: 'Standard of review focus', weight: 88, note: 'Will return there repeatedly.' },
    ],
    recentRulings: [
      {
        id: 'r1',
        caption: 'Rangel v. Continental Resources',
        year: 2024,
        outcome: 'Reversed the district court on standing',
      },
      {
        id: 'r2',
        caption: 'Greenfield Capital v. SEC',
        year: 2023,
        outcome: 'Affirmed agency interpretation',
      },
      {
        id: 'r3',
        caption: 'Donaldson v. State of California',
        year: 2022,
        outcome: 'Remanded for further factual findings',
      },
    ],
    bio: 'Before his 2009 elevation Okonkwo served as a magistrate in the Northern District. He is patient at oral argument and rarely interrupts a complete thought {1}, but draws counsel firmly back to the standard of review {2}. His opinions cite the record from memory and expect briefs to do the same {3}.',
  },
  {
    name: 'Hon. Priya Raman',
    court: 'Cal. Sup. Ct., Los Angeles',
    initials: 'PR',
    appointed: '2018',
    tenureYears: 8,
    tendencies: [
      { label: 'Procedural rigor', weight: 55, note: 'Lenient on form, strict on substance.' },
      { label: 'Hypothetical-driven', weight: 86, note: 'Uses pointed hypos to test theories.' },
      {
        label: 'Penalty for overstating',
        weight: 79,
        note: 'Will note an overstatement on the record.',
      },
      {
        label: 'Splits the difference',
        weight: 62,
        note: 'Comfortable when both sides overreach.',
      },
    ],
    recentRulings: [
      {
        id: 'r1',
        caption: 'Halverson Trust v. State',
        year: 2024,
        outcome: 'Granted writ in part',
      },
      {
        id: 'r2',
        caption: 'People v. Mercer',
        year: 2023,
        outcome: 'Suppressed digital evidence post-Carpenter',
      },
      {
        id: 'r3',
        caption: 'Westbrook v. Sentry Logistics',
        year: 2022,
        outcome: 'Certified class with narrowed definition',
      },
    ],
    bio: "Raman moves through argument with a series of pointed hypotheticals {1} aimed at the limits of each side's theory. She will penalize overstatement openly {2} but is comfortable splitting the difference when both sides overreach {3}.",
  },
  {
    name: 'Hon. Theodore Marsh',
    court: 'D. Mass., Patent',
    initials: 'TM',
    appointed: '2003',
    tenureYears: 23,
    tendencies: [
      {
        label: 'Claim construction priority',
        weight: 92,
        note: 'Markman first, everything after.',
      },
      { label: 'Tolerance for recycled arguments', weight: 14, note: 'Visibly annoyed by redux.' },
      {
        label: 'Preference for clean briefing',
        weight: 81,
        note: 'Cuts argument short when briefs hold.',
      },
      { label: 'Procedural rigor', weight: 74, note: 'Enforces local patent rules to the letter.' },
    ],
    recentRulings: [
      {
        id: 'r1',
        caption: 'Acme Semiconductors v. Lyrebird',
        year: 2024,
        outcome: "Construed disputed terms in plaintiff's favor",
      },
      {
        id: 'r2',
        caption: 'Brightline Optics v. Northstar',
        year: 2023,
        outcome: 'Granted summary judgment of non-infringement',
      },
      {
        id: 'r3',
        caption: 'Helix v. Patel Diagnostics',
        year: 2022,
        outcome: 'Denied transfer; case proceeded to trial',
      },
    ],
    bio: 'Marsh takes claim construction first {1} and treats it as the gravitational center of every patent matter. He cuts oral argument short when briefing is clean {2} and is visibly impatient with arguments recycled from prior motions {3}.',
  },
]

// ─── source pools ──────────────────────────────────────────────────────────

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
    citation: 'Procedural standards summary, Federal Judicial Center',
    court: 'FJC, Bench Book',
    year: 2023,
    pinpoint: 'Ch. 4 §3',
  },
  {
    id: 's2',
    citation: 'In re Aurora Construction MDL, slip op.',
    court: 'S.D.N.Y.',
    year: 2024,
    pinpoint: 'Slip op. at 12',
  },
  {
    id: 's3',
    citation: 'Velasquez, "Practical Civility in Commercial Litigation"',
    court: 'NYU L. Rev.',
    year: 2019,
  },
  {
    id: 's4',
    citation: 'Rangel v. Continental Resources, 78 F.4th 612',
    court: '9th Cir.',
    year: 2023,
  },
  {
    id: 's5',
    citation: 'Greenfield Capital v. SEC, 71 F.4th 200',
    court: '9th Cir.',
    year: 2023,
  },
  {
    id: 's6',
    citation: 'Halverson Trust v. State, 88 Cal.App.5th 411',
    court: 'Cal. Ct. App.',
    year: 2024,
  },
  {
    id: 's7',
    citation: 'Raman, "Hypotheticals in Trial Advocacy"',
    court: 'L.A. County Bar Journal',
    year: 2021,
  },
  {
    id: 's8',
    citation: 'Acme Semiconductors v. Lyrebird, claim construction order',
    court: 'D. Mass.',
    year: 2024,
    pinpoint: 'Order at 18',
  },
  {
    id: 's9',
    citation: 'D. Mass. Local Patent Rules',
    court: 'D. Mass.',
    year: 2022,
  },
  {
    id: 's10',
    citation: 'Bench profile, "The Marsh approach to Markman"',
    court: 'IP Law360',
    year: 2023,
  },
]

function sourcesFor(id: string): Source[] {
  const count = 5 + (seedFrom(id) % 3)
  const offset = seedFrom(id) % SOURCE_POOL.length
  const out: Source[] = []
  for (let i = 0; i < count; i++) {
    const base = SOURCE_POOL[(offset + i) % SOURCE_POOL.length] as PoolSource
    out.push({ ...base, marker: i + 1 })
  }
  return out
}

// ─── related judges pool ───────────────────────────────────────────────────

const RELATED_POOL: readonly Omit<RelatedJudge, 'similarity' | 'reason'>[] = [
  {
    id: 'rj1',
    name: 'Hon. Allison Choi',
    court: 'S.D.N.Y., Civil',
    initials: 'AC',
  },
  {
    id: 'rj2',
    name: 'Hon. Marcus Whitfield',
    court: '2d Cir.',
    initials: 'MW',
  },
  {
    id: 'rj3',
    name: 'Hon. Sara Bellinger',
    court: '1st Cir.',
    initials: 'SB',
  },
  {
    id: 'rj4',
    name: 'Hon. Wallace Greene',
    court: 'N.D. Cal.',
    initials: 'WG',
  },
  {
    id: 'rj5',
    name: 'Hon. Imani Roth',
    court: 'D. Mass., Patent',
    initials: 'IR',
  },
  {
    id: 'rj6',
    name: 'Hon. Carlos Ramírez',
    court: 'Cal. Sup. Ct., Orange',
    initials: 'CR',
  },
]

const RELATED_REASONS: readonly string[] = [
  'Tracks closely on Rule 12 outcomes {1} and rhetorical pacing.',
  'Similar deference profile in administrative review {2}.',
  'Shares a preference for early Markman {3} and tight claim charts.',
  'Comparable disposition on motions to dismiss in commercial matters {4}.',
  'Cites the same body of standard-of-review precedent {2}.',
  'Both notable for hypothetical-driven oral argument {1}.',
]

function relatedFor(id: string, primaryName: string): RelatedJudge[] {
  const base = seedFrom(id)
  const out: RelatedJudge[] = []
  let added = 0
  for (let i = 0; i < RELATED_POOL.length && added < 3; i++) {
    const candidate = RELATED_POOL[(base + i) % RELATED_POOL.length] as Omit<
      RelatedJudge,
      'similarity' | 'reason'
    >
    if (candidate.name === primaryName) continue
    const similarity = 55 + ((base + i * 13) % 41)
    const reason = RELATED_REASONS[(base + i * 7) % RELATED_REASONS.length] as string
    out.push({ ...candidate, similarity, reason })
    added++
  }
  return out
}

// ─── public API ────────────────────────────────────────────────────────────

export function dossierFor(id: string, query: string): JudgeDossier {
  // Try to honor the query: if it substring-matches a judge name or court,
  // return that profile. Otherwise fall back to the id-seeded pick.
  const q = query.trim().toLowerCase()
  const matched =
    q.length > 0
      ? JUDGES.find(
          (j) =>
            j.name.toLowerCase().includes(q) ||
            j.court.toLowerCase().includes(q) ||
            j.initials.toLowerCase() === q,
        )
      : undefined
  const blueprint = matched ?? (JUDGES[seedFrom(id) % JUDGES.length] as JudgeBlueprint)
  return {
    ...blueprint,
    sources: sourcesFor(id),
    related: relatedFor(id, blueprint.name),
  }
}
