// Feature-specific types live here. API-shape types should come from `src/api/types.ts`.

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
  description?: string
  status: 'done' | 'active' | 'pending'
}

/** How the bench is seated and evaluated: fast panel vs waiting for the whole panel. */
export type QuestioningMode = 'balanced' | 'full_accuracy'

export type CourtMode = 'trial_motion' | 'appellate_oral'

export type UserRole = 'appellant' | 'appellee'

/** Multi-agent judge configuration sent on the live-hearing websocket. */
export interface PanelAgent {
  id: string
  name: string
  color: string
  description: string
  triggers: string[]
  example_questions: string[]
  extra_prompt: string
  version?: number
  is_custom?: boolean
  voice_id?: string
}

export interface StructuredBriefAnalysis {
  parties: string[]
  claims: string[]
  citedCases: string[]
  argumentBullets: string[]
  strengths: string[]
  weaknesses: string[]
  summary: string
}

export interface CaseSideAnalysis {
  side: 'plaintiff' | 'defense'
  label: string
  structured: StructuredBriefAnalysis | null
}

/** One panelist's candidate question from a deliberation round. */
export interface AgentQuestionCandidate {
  agentId: string
  agentName: string
  color: string
  question: string
  selected: boolean
  /** 'question' from the judge panel; 'counter' from the counter-argument pipeline. */
  questionType?: string
}

/**
 * One bench deliberation round: every candidate the panel produced for a single
 * interrupt, grouped by the backend's shared batch timestamp, with the spoken
 * winner flagged.
 */
export interface DeliberationRound {
  id: string
  timestamp: string
  candidates: AgentQuestionCandidate[]
}

// ── Trajectory-generation pipeline (the "Begin Hearing" interpretability view) ──

export type PipelineStageId = 'services' | 'parse' | 'issues' | 'agendas' | 'mcts' | 'ready'

export type PipelineStageStatus = 'pending' | 'active' | 'done' | 'error'

export interface PipelineStage {
  id: PipelineStageId
  label: string
  status: PipelineStageStatus
  detail?: string
  meta?: Record<string, number>
}

/** One search-tree node, streamed from the backend `node` SSE events. */
export interface MctsNode {
  id: number
  parent: number
  depth: number
  title: string
}

export interface HearingPipeline {
  stages: PipelineStage[]
  mctsNodes: MctsNode[]
  /** false while preparing (full view), true once ready (reopenable summary strip). */
  collapsed: boolean
}
