import type { Translator } from '@/i18n/translate'
import { EFFORT_LEVELS, readEffortChanged, readEffortLevel, type EffortChoice, type EffortLevel, type ModelEfforts } from '@/types/effort'

type Translate = Translator['t']

/** Offered for a model that says nothing about its levels: the server refuses what it cannot do. */
const UNKNOWN_MODEL_LEVELS: readonly EffortLevel[] = ['low', 'medium', 'high']

/** The levels common to every model the conversation may run on. */
export function offeredEfforts(models: readonly ModelEfforts[]): EffortLevel[] {
  const lists = models.length > 0 ? models.map((m) => m.supported ?? UNKNOWN_MODEL_LEVELS) : [UNKNOWN_MODEL_LEVELS]
  return EFFORT_LEVELS.filter((level) => lists.every((list) => list.includes(level)))
}

/** True when every model SAID it has no effort setting. */
export const hasNoEffortSetting = (models: readonly ModelEfforts[]): boolean =>
  models.length > 0 && models.every((m) => m.supported?.length === 0)

export interface EffortState {
  choice: EffortChoice | null
  /** The level the engine last confirmed. */
  applied: EffortLevel | null
  /** Chosen, but no turn has run with it yet. */
  awaiting: boolean
  /** The model's own level, when it announces one. */
  modelDefault: EffortLevel | null
}

export const effortName = (t: Translate, choice: EffortChoice | null): string => t(`routing.effort.names.${choice ?? 'default'}`)

/** True when the engine ran at another level than the one the person chose. */
export const effortDiffers = ({ choice, applied, awaiting }: EffortState): boolean =>
  !awaiting && applied !== null && readEffortLevel(choice) !== null && applied !== choice

/** The effort in a few words, for the composer's chip: what is used, and what was chosen when it is not the same. */
export function effortSummary(t: Translate, state: EffortState): string {
  const { choice, applied, awaiting, modelDefault } = state
  const chosen = effortName(t, choice)
  if (applied && awaiting) return t('routing.effort.chip.next', { applied: effortName(t, applied), chosen })
  if (applied && effortDiffers(state)) return t('routing.effort.chip.differs', { applied: effortName(t, applied), chosen })
  if (choice !== null && choice !== 'auto') return chosen
  const level = applied ?? (choice === null ? modelDefault : null)
  if (level) return t('routing.effort.chip.at', { chosen, level: effortName(t, level) })
  return t(choice === 'auto' ? 'routing.effort.chip.auto' : 'routing.effort.chip.default')
}

/** Where there is no room: the level in use, and "auto" when it is Auto's. The menu and the chip's name say the rest. */
export function effortShort(t: Translate, state: EffortState): string {
  const { choice, applied } = state
  if (choice === 'auto' && !state.awaiting) return applied ? effortSummary(t, state) : effortName(t, choice)
  return effortName(t, applied ?? choice ?? state.modelDefault)
}

/** The thread's line, in pieces: the level, then who asked for it and why. */
export function effortChangedText(t: Translate, metadata: object | undefined): { level: string; details: string[] } {
  const { effort, requested, source, reason } = readEffortChanged(metadata ?? {})
  return {
    level: effort ? effortName(t, effort) : t(source === 'default' ? 'routing.effort.names.default' : 'routing.effort.line.unknown'),
    details: [
      source && !(source === 'default' && !effort) ? t(`routing.effort.line.source.${source}`) : '',
      requested && requested !== effort ? t('routing.effort.line.asked', { level: effortName(t, requested) }) : '',
      reason ? t(`routing.effort.line.reason.${reason}`) : '',
    ].filter(Boolean),
  }
}
