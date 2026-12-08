const RAD_TO_DEG = 180 / Math.PI

/**
 * Yaw and pitch, in degrees, from MediaPipe's 4x4 facial transformation
 * matrix (column-major, 16 numbers).
 *
 * The face's forward axis is the matrix's third column. Facing the camera
 * gives (0, 0, 1) and both angles near zero. Whether the source matrix is
 * row- or column-major only flips the signs, and every metric downstream uses
 * magnitudes or oscillations, so the sign convention is deliberately not
 * load-bearing.
 */
export function headAnglesFromMatrix(data: ArrayLike<number>): { yaw: number; pitch: number } {
  const fx = data[8] ?? 0
  const fy = data[9] ?? 0
  const fz = data[10] ?? 1
  return {
    yaw: Math.atan2(fx, fz) * RAD_TO_DEG,
    pitch: Math.atan2(fy, Math.hypot(fx, fz)) * RAD_TO_DEG,
  }
}

/**
 * Eye direction from the face landmarker's ARKit-style blendshapes.
 *
 * Returns roughly -1..1 per axis with zero centred. Left and right eye names
 * are mirrored ("in" on one eye is "out" on the other), so the two eyes are
 * averaged in a common frame.
 */
export function eyeDirectionFromBlendshapes(
  categories: ReadonlyArray<{ categoryName: string; score: number }>,
): { eyeH: number; eyeV: number } {
  const score = (name: string) => categories.find((c) => c.categoryName === name)?.score ?? 0
  const eyeH =
    (score('eyeLookOutLeft') -
      score('eyeLookInLeft') +
      score('eyeLookInRight') -
      score('eyeLookOutRight')) /
    2
  const eyeV =
    (score('eyeLookUpLeft') +
      score('eyeLookUpRight') -
      score('eyeLookDownLeft') -
      score('eyeLookDownRight')) /
    2
  return { eyeH, eyeV }
}
