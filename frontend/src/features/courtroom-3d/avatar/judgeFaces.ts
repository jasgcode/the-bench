/**
 * The preset faces a hearing can seat on the bench.
 *
 * Built with MPFB (MakeHuman for Blender) from CC0 assets by
 * `tools/avatars/build_judges.sh`, which is the place to add or change one.
 * Each GLB carries the 52 ARKit morph targets the rig binds to.
 */
export interface JudgeFace {
  id: string
  /**
   * The judge's name, shown in the picker and on the bench nameplate. A name
   * is easier to hold on to than "Face 3" when the face is all you see.
   */
  label: string
  /** Alt text for the thumbnail: what a sighted user sees, in a few words. */
  description: string
  modelUrl: string
  thumbnailUrl: string
}

const face = (n: number, label: string, description: string): JudgeFace => ({
  id: `judge-${n}`,
  label,
  description,
  modelUrl: `/models/judges/judge-${n}.glb`,
  thumbnailUrl: `/models/judges/judge-${n}.jpg`,
})

export const JUDGE_FACES: readonly JudgeFace[] = [
  face(
    1,
    'Justice Okafor',
    'Older Black woman with a tall white afro and gold hoop earrings, burgundy suit',
  ),
  face(
    2,
    'Justice Lin',
    'Middle-aged East Asian man with short charcoal-grey hair and a red bow tie, navy suit',
  ),
  face(3, 'Justice Alvarez', 'Elderly, heavy-set olive-skinned man, bald, with a full white beard'),
  face(
    4,
    'Justice Rao',
    'South Asian woman with grey hair pulled back and bold red glasses, green suit',
  ),
  face(
    5,
    'Justice Kowalski',
    'Pale, freckled woman with a bright red bob and a white lace jabot, black suit',
  ),
]

export const DEFAULT_JUDGE_FACE_ID = JUDGE_FACES[0]!.id

/** The face for an id, or the default for an unknown or missing one. */
export function judgeFaceById(id: string | null | undefined): JudgeFace {
  return JUDGE_FACES.find((f) => f.id === id) ?? JUDGE_FACES[0]!
}
