import type { HearingDocumentResult } from './hooks/useHearingSession'
import type { UserRole } from './types'

export const GENERATED_BRIEF_DISCLAIMER =
  'Written by The Bench from your brief for a practice hearing. Not filed by any party. ' +
  'Check every authority before you rely on it.'

/**
 * The brief The Bench drafted, if this hearing has one, and the side it argues
 * for. Plaintiff is the appellant's slot throughout the hearing.
 */
export function generatedBriefOf(session: {
  plaintiff: HearingDocumentResult | null
  defense: HearingDocumentResult | null
}): { document: HearingDocumentResult; role: UserRole } | null {
  if (session.plaintiff?.aiGenerated) return { document: session.plaintiff, role: 'appellant' }
  if (session.defense?.aiGenerated) return { document: session.defense, role: 'appellee' }
  return null
}

/** Plain text with the disclaimer on top, so the label travels with the file. */
export function generatedBriefFile(
  document: HearingDocumentResult,
  role: UserRole,
): { filename: string; contents: string } {
  const filename = /^[\w.-]+\.txt$/.test(document.filename)
    ? document.filename
    : `ai-generated-${role}-brief.txt`
  const header = `AI-GENERATED ${role.toUpperCase()} BRIEF\n${GENERATED_BRIEF_DISCLAIMER}\n\n`
  return { filename, contents: header + document.extractedText }
}
