export type SocraticFocus = 'doctrine' | 'application' | 'counterargument'
export type SocraticSource = 'model' | 'fallback'

export interface SocraticExchange {
  question: string
  answer: string
  feedback: string | null
}

export interface SocraticSessionContent {
  kind: 'socratic'
  version: 1
  topic: string
  focus: SocraticFocus
  exchanges: SocraticExchange[]
  currentQuestion: string | null
  source: SocraticSource
}
