// Per-hearing content derivation. Until a backend exposes real records,
// each id deterministically maps to a judge, score profile, agenda
// progression, and a transcript template that mentions the case title.

export type Speaker = 'judge' | 'plaintiff' | 'defense' | 'witness' | 'clerk'

export interface Turn {
  id: string
  speaker: Speaker
  role: string
  time: string
  text: string
}

export interface Score {
  id: string
  label: string
  value: number
  delta: number
  hint: string
}

export interface AgendaItem {
  id: string
  label: string
  status: 'done' | 'active' | 'pending'
}

export type JudgeMoodValue = 'patient' | 'engaged' | 'skeptical' | 'impatient'

export interface JudgeProfile {
  name: string
  court: string
  initials: string
  appointed: string
  moodLabel: string
  moodValue: JudgeMoodValue
  notes: string[]
}

// ─── seeded picker ─────────────────────────────────────────────────────────

function seedFrom(id: string): number {
  let h = 5381
  for (let i = 0; i < id.length; i++) {
    h = ((h * 33) ^ id.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

function pick<T>(items: readonly T[], id: string, salt = 0): T {
  const i = (seedFrom(id) + salt) % items.length
  // items.length > 0 always for our static arrays; assertion is safe.
  return items[i] as T
}

// ─── judges ────────────────────────────────────────────────────────────────

const JUDGES: readonly JudgeProfile[] = [
  {
    name: 'Hon. Maria Velasquez',
    court: 'S.D.N.Y., Civil',
    initials: 'MV',
    appointed: 'Appointed 2014',
    moodLabel: 'Engaged',
    moodValue: 'engaged',
    notes: [
      'Prefers concise framing; will redirect at the second tangent.',
      'Strict on evidentiary foundation before exhibits go in.',
      'Tolerates colloquy; impatient with rhetoric without citation.',
    ],
  },
  {
    name: 'Hon. Daniel Okonkwo',
    court: '9th Cir., Appellate',
    initials: 'DO',
    appointed: 'Appointed 2009',
    moodLabel: 'Patient',
    moodValue: 'patient',
    notes: [
      'Pulls counsel back to the standard of review when arguments wander.',
      'Cites the record from memory; expects you to do the same.',
      'Reserves questions until counsel finishes a complete thought.',
    ],
  },
  {
    name: 'Hon. Priya Raman',
    court: 'Cal. Sup. Ct., Los Angeles',
    initials: 'PR',
    appointed: 'Appointed 2018',
    moodLabel: 'Skeptical',
    moodValue: 'skeptical',
    notes: [
      'Asks pointed hypotheticals to test the limits of your theory.',
      'Penalizes overstated propositions sharply.',
      'Comfortable splitting the difference if both sides overreach.',
    ],
  },
  {
    name: 'Hon. Theodore Marsh',
    court: 'D. Mass., Patent',
    initials: 'TM',
    appointed: 'Appointed 2003',
    moodLabel: 'Impatient',
    moodValue: 'impatient',
    notes: [
      'Wants claim construction first, then everything else.',
      'Cuts oral argument short when the briefing is clean.',
      'Visibly annoyed by recycled arguments from prior motions.',
    ],
  },
]

export function judgeFor(id: string): JudgeProfile {
  return pick(JUDGES, id)
}

// ─── scores ────────────────────────────────────────────────────────────────

const SCORE_PROFILES: readonly Score[][] = [
  [
    {
      id: 'persuasion',
      label: 'Persuasion',
      value: 78,
      delta: 4,
      hint: 'Tracks how well your framing lands.',
    },
    {
      id: 'procedure',
      label: 'Procedural form',
      value: 88,
      delta: 1,
      hint: 'Address, objections, decorum.',
    },
    { id: 'clarity', label: 'Clarity', value: 71, delta: -1, hint: 'Concision and signposting.' },
    {
      id: 'evidence',
      label: 'Evidentiary support',
      value: 64,
      delta: 3,
      hint: 'Citations to record and authority.',
    },
  ],
  [
    {
      id: 'persuasion',
      label: 'Persuasion',
      value: 62,
      delta: -2,
      hint: 'Tracks how well your framing lands.',
    },
    {
      id: 'procedure',
      label: 'Procedural form',
      value: 75,
      delta: 2,
      hint: 'Address, objections, decorum.',
    },
    { id: 'clarity', label: 'Clarity', value: 58, delta: -4, hint: 'Concision and signposting.' },
    {
      id: 'evidence',
      label: 'Evidentiary support',
      value: 70,
      delta: 1,
      hint: 'Citations to record and authority.',
    },
  ],
  [
    {
      id: 'persuasion',
      label: 'Persuasion',
      value: 49,
      delta: -5,
      hint: 'Tracks how well your framing lands.',
    },
    {
      id: 'procedure',
      label: 'Procedural form',
      value: 66,
      delta: -1,
      hint: 'Address, objections, decorum.',
    },
    { id: 'clarity', label: 'Clarity', value: 44, delta: -3, hint: 'Concision and signposting.' },
    {
      id: 'evidence',
      label: 'Evidentiary support',
      value: 41,
      delta: 0,
      hint: 'Citations to record and authority.',
    },
  ],
  [
    {
      id: 'persuasion',
      label: 'Persuasion',
      value: 84,
      delta: 2,
      hint: 'Tracks how well your framing lands.',
    },
    {
      id: 'procedure',
      label: 'Procedural form',
      value: 79,
      delta: -1,
      hint: 'Address, objections, decorum.',
    },
    { id: 'clarity', label: 'Clarity', value: 82, delta: 5, hint: 'Concision and signposting.' },
    {
      id: 'evidence',
      label: 'Evidentiary support',
      value: 68,
      delta: 2,
      hint: 'Citations to record and authority.',
    },
  ],
]

export function scoresFor(id: string): Score[] {
  return [...pick(SCORE_PROFILES, id)]
}

// ─── agenda ────────────────────────────────────────────────────────────────

const AGENDA_LABELS = [
  'Calling of the case',
  'Preliminary motions',
  'Opening statements',
  'Witness testimony',
  'Closing arguments',
  'Ruling',
] as const

export function agendaFor(id: string): AgendaItem[] {
  // Active step rotates from index 1 to 4 across hearings, at least the
  // calling has happened, and we haven't reached the ruling yet.
  const activeIdx = 1 + (seedFrom(id) % 4)
  return AGENDA_LABELS.map((label, i) => ({
    id: String(i + 1),
    label,
    status: i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'pending',
  }))
}

// ─── transcript ────────────────────────────────────────────────────────────

export function transcriptFor(id: string, title: string, judge: JudgeProfile): Turn[] {
  const department = judge.court.split(', ')[0]
  const judgeShortName = judge.name.replace(/^Hon\.\s+/, '')
  const judgeRole = `Hon. ${judgeShortName.split(/\s+/).slice(-1)[0]}`
  // Two transcript variants seeded by id so the same case always reads the
  // same way, but distinct cases differ.
  const variant = seedFrom(id) % 2

  if (variant === 0) {
    return [
      {
        id: 't1',
        speaker: 'clerk',
        role: 'Court Clerk',
        time: '10:02',
        text: `All rise. ${department} is now in session, the Honorable ${judgeShortName} presiding.`,
      },
      {
        id: 't2',
        speaker: 'judge',
        role: judgeRole,
        time: '10:03',
        text: `You may be seated. Calling the matter of ${title}. Counsel, please state your appearances for the record.`,
      },
      {
        id: 't3',
        speaker: 'plaintiff',
        role: 'Plaintiff',
        time: '10:03',
        text: `Good morning, Your Honor. Appearing for the plaintiff in ${title}.`,
      },
      {
        id: 't4',
        speaker: 'defense',
        role: 'Defense',
        time: '10:04',
        text: `Your Honor, appearing for the defense. With me at counsel table is our in-house liaison.`,
      },
      {
        id: 't5',
        speaker: 'judge',
        role: judgeRole,
        time: '10:04',
        text: `Thank you. Plaintiff, are you prepared to deliver your opening?`,
      },
      {
        id: 't6',
        speaker: 'plaintiff',
        role: 'Plaintiff',
        time: '10:05',
        text: `We are, Your Honor.`,
      },
    ]
  }

  return [
    {
      id: 't1',
      speaker: 'clerk',
      role: 'Court Clerk',
      time: '09:31',
      text: `All rise. ${department}, the Honorable ${judgeShortName} presiding. The Court is now in session.`,
    },
    {
      id: 't2',
      speaker: 'judge',
      role: judgeRole,
      time: '09:32',
      text: `Be seated. We're here on the matter of ${title}. I've reviewed both briefs in full. Plaintiff, you may proceed when ready.`,
    },
    {
      id: 't3',
      speaker: 'plaintiff',
      role: 'Plaintiff',
      time: '09:32',
      text: `Thank you, Your Honor. May it please the Court, the central question before this bench in ${title} is one this Circuit has addressed only obliquely.`,
    },
    {
      id: 't4',
      speaker: 'judge',
      role: judgeRole,
      time: '09:34',
      text: `Counsel, before you proceed, the Court is familiar with the doctrinal posture. Direct me to the operative facts.`,
    },
    {
      id: 't5',
      speaker: 'plaintiff',
      role: 'Plaintiff',
      time: '09:35',
      text: `Of course, Your Honor. The record establishes three uncontested facts that, taken together, foreclose the defense's principal theory.`,
    },
  ]
}
