// Helpers used only inside the hearing feature.

const WRAPPING_FENCE = /^```[a-zA-Z]*\n([\s\S]*?)\n```$/
const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g

/**
 * Defensive client-side cleanup of model scaffolding the backend may not have
 * stripped: a single code fence wrapping the whole answer, and stray <think> blocks.
 */
export function cleanBody(raw: string): string {
  let text = raw.trim()
  const fenced = text.match(WRAPPING_FENCE)
  if (fenced && fenced[1] !== undefined) text = fenced[1].trim()
  return text.replace(THINK_BLOCK, '').trim()
}
