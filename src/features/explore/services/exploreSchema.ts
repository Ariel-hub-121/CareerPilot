import type { AnalysisMode } from '../../../types/domain'
import type {
  Answer,
  ExploreAnalysisPayload,
  ExploreAnalysisResult,
} from '../types'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  if (!value.every((item): item is string => typeof item === 'string')) {
    return null
  }
  return value
}

function isAnalysisMode(value: unknown): value is AnalysisMode {
  return value === 'live_ai' || value === 'prewritten_demo'
}

export function parseAnswer(value: unknown): Answer | null {
  if (!isRecord(value)) return null
  if (typeof value.questionId !== 'string' || !value.questionId) {
    return null
  }
  if (typeof value.text !== 'string') return null
  if (value.choice !== undefined && typeof value.choice !== 'string') {
    return null
  }

  return {
    questionId: value.questionId,
    text: value.text,
    ...(typeof value.choice === 'string' ? { choice: value.choice } : {}),
  }
}

export function parseAnswers(value: unknown): Record<string, Answer> {
  if (!isRecord(value)) return {}
  const parsed: Record<string, Answer> = {}
  for (const [key, item] of Object.entries(value)) {
    const answer = parseAnswer(item)
    if (answer) {
      parsed[key] = answer
    }
  }
  return parsed
}

export function parseAnalysisPayload(
  value: unknown,
): ExploreAnalysisPayload | null {
  if (!isRecord(value)) return null
  if (typeof value.headline !== 'string') return null

  const recommendedRoles = toStringArray(value.recommendedRoles)
  const hardSkills = toStringArray(value.hardSkills)
  const softSkills = toStringArray(value.softSkills)
  const resumeBullets = toStringArray(value.resumeBullets)

  if (!recommendedRoles || !hardSkills || !softSkills || !resumeBullets) {
    return null
  }

  if (!isRecord(value.preferences)) return null
  const { primaryGoal, workStyle } = value.preferences
  const dealBreakers = toStringArray(value.preferences.dealBreakers)

  if (
    typeof primaryGoal !== 'string' ||
    typeof workStyle !== 'string' ||
    !dealBreakers
  ) {
    return null
  }

  return {
    headline: value.headline,
    recommendedRoles,
    hardSkills,
    softSkills,
    resumeBullets,
    preferences: {
      primaryGoal,
      workStyle,
      dealBreakers,
    },
  }
}

export function parseAnalysisResult(
  value: unknown,
): ExploreAnalysisResult | null {
  if (!isRecord(value)) return null
  if (!isAnalysisMode(value.analysisMode)) return null

  const payload = parseAnalysisPayload(value)
  if (!payload) return null

  return {
    ...payload,
    analysisMode: value.analysisMode,
  }
}