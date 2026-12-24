import { useId, useRef } from 'react'
import { useT } from '@/i18n'
import type { ConversationEffort } from '@/hooks/useConversationEffort'
import { readEffortLevel, type EffortChoice } from '@/types/effort'
import { effortDiffers, effortName, effortShort, effortSummary } from '@/utils/effort'

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-indigo-400'
/** 28px, and 44px on a touch screen, like the rest of the menu. */
const OPTION = `inline-flex min-h-7 items-center rounded border px-2 text-[11px] transition-colors pointer-coarse:min-h-11 pointer-coarse:px-3 ${FOCUS}`

/** Room for the chip, in px: under the first it says the model and the level only; under the second it drops its icons too. */
export const NARROW_CHIP = 240
export const TINY_CHIP = 100

const capitalized = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1)

/** The effort after the model's name, in the composer's chip. Nothing on a model or a server without the setting. */
export function EffortChipText({ effort, narrow }: { effort: ConversationEffort; narrow: boolean }) {
  const { t } = useT()
  if (!effort.supported || effort.none) return null
  const text = effortSummary(t, effort.state)
  return (
    <span data-testid="effort-chip" className="min-w-6 max-w-[14rem] truncate text-gray-400" title={`${t('routing.effort.title')} · ${text}`}>
      · {narrow ? effortShort(t, effort.state) : text}
    </span>
  )
}

/** The same, for the chip's accessible name: `''` when there is nothing to say. */
export function useEffortAria(effort: ConversationEffort): string {
  const { t } = useT()
  return !effort.supported || effort.none ? '' : ` · ${t('routing.effort.title')}: ${effortSummary(t, effort.state)}`
}

/**
 * How hard the model thinks, in the model's own menu: Auto, then the levels it offers.
 * What is in use is said in words under them, and so is a refusal.
 */
export function EffortSection({ effort }: { effort: ConversationEffort }) {
  const { t } = useT()
  const titleId = useId()
  const helpId = useId()
  const group = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const { state, refusal, choose, offered, none, several, unknown, autoAvailable, saving } = effort
  if (!effort.supported) return null
  const { choice, applied, awaiting, modelDefault } = state
  const level = readEffortLevel(choice)
  const notOffered = choice === 'auto' ? !autoAvailable : !unknown && level !== null && !offered.includes(level)

  const status = none
    ? [t('routing.effort.status.none'), choice ? t('routing.effort.status.kept', { chosen: effortName(t, choice) }) : '']
    : [
        unknown ? t('routing.effort.status.unknown') : several && offered.length === 0 ? t('routing.effort.status.noCommon') : '',
        state.unconfirmed ? effortSummary(t, state) : '',
        choice === null
          ? modelDefault
            ? t('routing.effort.status.defaultAt', { level: effortName(t, modelDefault) })
            : t('routing.effort.status.default')
          : choice === 'auto' && autoAvailable
            ? t('routing.effort.status.auto')
            : '',
        effortDiffers(state) ? t('routing.effort.status.differs', { chosen: effortName(t, choice), applied: effortName(t, applied) }) : notOffered ? t('routing.effort.status.notOffered', { level: effortName(t, choice) }) : '',
        awaiting ? t(effort.running ? 'routing.effort.status.nextRunning' : 'routing.effort.status.next') : '',
      ]

  const option = (value: EffortChoice) => {
    const on = choice === value
    return (
      <button
        key={value}
        ref={value === (autoAvailable ? 'auto' : offered[0]) ? first : undefined}
        type="button"
        aria-pressed={on}
        // Not `disabled`: the focus must stay here while the change is saved.
        aria-disabled={saving || undefined}
        onClick={() => !on && choose(value)}
        className={`${OPTION} ${on ? 'border-violet-400 bg-violet-500/30 text-violet-100' : 'border-white/[0.12] text-gray-300 hover:bg-white/[0.06]'}`}
      >
        {capitalized(effortName(t, value))}
      </button>
    )
  }

  return (
    <div ref={group} tabIndex={-1} role="group" aria-labelledby={titleId} aria-describedby={none ? undefined : helpId} aria-busy={saving || undefined} data-testid="effort-section" className="space-y-1.5 border-b border-white/[0.06] px-3 py-2.5">
      <div>
        <p id={titleId} className="text-xs text-gray-100">{t('routing.effort.title')}</p>
        {!none && <p id={helpId} className="text-[10px] leading-snug text-gray-500">{t('routing.effort.help')}</p>}
      </div>
      {!none && (
        <div className="flex flex-wrap gap-1.5">
          {autoAvailable && option('auto')}
          {offered.map(option)}
        </div>
      )}
      <p data-testid="effort-status" aria-live="polite" className="text-[11px] leading-snug text-gray-400">
        {status.filter(Boolean).join(' ')}
      </p>
      {refusal && (
        <p role="alert" data-testid="effort-refusal" className="text-[11px] leading-snug text-red-300">
          <EffortRefusalText refusal={refusal} />
        </p>
      )}
      {choice !== null && (
        <button
          type="button"
          aria-disabled={saving || undefined}
          onClick={() => {
            // This button goes away with the choice: the focus stays in the section.
            const focusTarget = first.current ?? group.current
            focusTarget?.focus()
            choose(null)
          }}
          className={`inline-flex min-h-6 items-center rounded text-[11px] text-indigo-300 underline underline-offset-2 hover:text-indigo-200 pointer-coarse:min-h-11 ${FOCUS}`}
        >
          {t('routing.effort.back')}
        </button>
      )}
    </div>
  )
}

function EffortRefusalText({ refusal: { asked, reason } }: { refusal: NonNullable<ConversationEffort['refusal']> }) {
  const { t } = useT()
  if (reason.kind !== 'not_supported') return t(`routing.effort.refused.${reason.kind}`)
  if (reason.supported?.length === 0) return t('routing.effort.status.none')
  const levels = reason.supported?.map((l) => effortName(t, l)).join(', ')
  return [t('routing.effort.refused.not_supported', { level: effortName(t, asked) }), levels ? t('routing.effort.refused.available', { levels }) : ''].filter(Boolean).join(' ')
}
