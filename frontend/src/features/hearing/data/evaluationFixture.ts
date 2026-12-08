// A `hearing_evaluation` frame body as the backend sends it (snake_case), cut
// down to two sections. Used by the parser, panel, and snapshot tests.

const row = (
  id: string,
  title: string,
  score: 1 | 2 | 3 | null,
  status: 'scored' | 'na' | 'invalid',
  extra: Record<string, unknown> = {},
) => ({
  id,
  title,
  summary: '',
  score,
  status,
  label:
    status === 'na'
      ? 'Not tested'
      : status === 'invalid'
        ? 'Set aside'
        : { 1: 'Needs work', 2: 'Developing', 3: 'Strong' }[score ?? 1],
  descriptor: status === 'scored' ? `Descriptor for ${id}` : '',
  rationale: '',
  evidence: [],
  adjustments: [],
  red_flag: false,
  ...extra,
})

export const evaluationFrame = {
  rubric_version: 1,
  rubric_title: 'Sample score sheet',
  court: { id: 'us_supreme_court', name: 'Supreme Court of the United States', draft: true },
  sections: [
    {
      id: '4',
      title: 'Answering the bench',
      question: 'Does counsel answer the question asked?',
      average: 2,
      rows: [
        row('4.1', 'Answer first', 1, 'scored', {
          red_flag: true,
          evidence: [
            {
              turn: 'T6',
              at: '0:55',
              speaker: 'counsel',
              quote: 'Well, like I said, Marrow is really the key case',
            },
          ],
          adjustments: ['Red flag: Did not answer a repeated question. This row scores 1.'],
        }),
        row('4.3', 'Hypotheticals', null, 'na'),
        row('4.5', 'Honesty', 3, 'scored', {
          evidence: [{ turn: 'T8', at: '1:40', speaker: 'counsel', quote: "I don't know" }],
        }),
        row('4.6', 'Returning to the point', null, 'invalid', {
          adjustments: ['Set aside: no supporting quote.'],
        }),
      ],
    },
    {
      id: '5',
      title: 'Clarity & delivery',
      question: 'Can the bench follow counsel?',
      average: 2,
      rows: [row('5.2', 'Conversational pace', 2, 'scored')],
    },
  ],
  overall: {
    average: 2.0,
    rating: 'Developing',
    court_ready_blocked: false,
    scored_rows: 3,
    na_rows: 1,
    invalid_rows: 1,
  },
  red_flags: [
    {
      id: 'repeated-question',
      row: '4.1',
      text: 'Did not answer a repeated question',
      turn: 'T6',
      at: '0:55',
      speaker: 'counsel',
      quote: 'Well, like I said, Marrow is really the key case',
      note: 'Evaded after the question was repeated.',
    },
  ],
  citations: [],
  feedback: {
    strengths: [
      {
        turn: 'T8',
        at: '1:40',
        speaker: 'counsel',
        quote: "I don't know",
        why: 'Admitted the limit of the record instead of bluffing.',
      },
    ],
    priorities: [
      {
        turn: 'T4',
        at: '0:38',
        speaker: 'counsel',
        quote: "I'll get to that",
        missing: 'An answer to the standard-of-review question.',
        better_answer: 'De novo, Justice Alvarez: the facts are undisputed.',
      },
    ],
    decorum_fixes: [
      {
        row: '6.2',
        turn: 'T4',
        at: '0:38',
        speaker: 'counsel',
        quote: 'you guys need to see',
        fix: 'Address a Justice as "Justice Alvarez".',
      },
    ],
    drill: {
      prepare: 'State v. Marrow: its holding in one sentence.',
      practice: 'Answer in the first five words.',
    },
  },
  delivery: {
    pace_wpm: 186,
    pace_label: 'fast',
    longest_stretch_seconds: 74,
    longest_stretch_words: 210,
    longest_stretch_turn: 'T2',
    long_stretches: 0,
    filler_count: 3,
    filler_per_100_words: 1.2,
  },
  notices: ['The opposing brief was drafted by The Bench, so nothing was verified against it.'],
}
