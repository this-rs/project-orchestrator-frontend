import { useState, useCallback, useMemo } from 'react'
import type { ContentBlock } from '@/types'
import { Check, Clock } from 'lucide-react'
import { useT } from '@/i18n'
import { useChatComposerQuestionId, useChatSessionActivity } from './ChatSessionContext'
import { questionAwaitsPerson } from './sessionQuestion'
import { normalizeQuestions } from './questionResponse'

interface AskUserQuestionBlockProps {
  block: ContentBlock
  onRespond: (requestId: string, response: string) => boolean | void
  disabled?: boolean
}

export function AskUserQuestionBlock({ block, onRespond, disabled }: AskUserQuestionBlockProps) {
  const { t } = useT()
  /**
   * What the server says this conversation is doing. This card is answerable
   * ONLY on a positive verdict (`question_open`); see `questionAwaitsPerson`
   * for why the unknown case is closed rather than open. Without it, a question
   * whose turn ended — interrupted, as on session cadfa92b — kept offering a
   * Send button that answered a tool which no longer existed: the API refused,
   * nothing was said, and the conversation looked broken.
   */
  const sessionActivity = useChatSessionActivity()
  const composerQuestionId = useChatComposerQuestionId()
  const inComposer = composerQuestionId !== undefined
  const awaitsPerson = !inComposer && questionAwaitsPerson(sessionActivity)
  const questions = useMemo(() => normalizeQuestions(block.metadata?.questions), [block.metadata?.questions])

  // Initialize from persisted metadata (survives page reload / history replay)
  const persistedSubmitted = !!block.metadata?.submitted
  const persistedResponse = (block.metadata?.response as string) ?? ''

  const [selections, setSelections] = useState<Map<number, Set<number>>>(() => new Map())
  const [freeText, setFreeText] = useState('')
  const [locallySubmitted, setSubmitted] = useState(false)
  const submitted = persistedSubmitted || locallySubmitted
  const [sendFailed, setSendFailed] = useState(false)

  const toggleOption = useCallback((questionIndex: number, optionIndex: number, multiSelect: boolean) => {
    setSelections((prev) => {
      const next = new Map(prev)
      const current = next.get(questionIndex) || new Set<number>()

      if (multiSelect) {
        // Checkbox: toggle
        const updated = new Set(current)
        if (updated.has(optionIndex)) {
          updated.delete(optionIndex)
        } else {
          updated.add(optionIndex)
        }
        next.set(questionIndex, updated)
      } else {
        // Radio: clear and set
        next.set(questionIndex, new Set([optionIndex]))
      }

      return next
    })
  }, [])

  const formatResponse = useCallback(() => {
    const lines: string[] = []

    questions.forEach((q, qIndex) => {
      const selected = selections.get(qIndex) || new Set()
      const labels = Array.from(selected)
        .map((optIndex) => q.options[optIndex]?.label)
        .filter(Boolean)

      if (labels.length > 0) {
        if (questions.length === 1) {
          // Single question: just the labels
          lines.push(labels.join(', '))
        } else {
          // Multiple questions: prefix with header or question
          const prefix = q.header || q.question
          lines.push(`${prefix}: ${labels.join(', ')}`)
        }
      }
    })

    // Add free text if provided
    if (freeText.trim()) {
      lines.push(freeText.trim())
    }

    return lines.join('\n')
  }, [questions, selections, freeText])

  const handleSubmit = useCallback(() => {
    const response = formatResponse()
    if (!response) return

    const toolCallId = (block.metadata?.tool_call_id as string) || block.id
    // Only flip to "submitted" once the answer actually left: a dead socket
    // makes onRespond return false and the question must stay answerable.
    if (onRespond(toolCallId, response) === false) {
      setSendFailed(true)
      return
    }
    setSendFailed(false)
    setSubmitted(true)
  }, [formatResponse, onRespond, block.id, block.metadata?.tool_call_id])

  // Check if at least one option is selected or free text is provided
  const hasSelection = Array.from(selections.values()).some((set) => set.size > 0) || freeText.trim().length > 0
  const isDisabled = disabled || submitted

  // The pending question has exactly one form, inside the composer. History
  // becomes visible again once respondInput stamps its persisted answer.
  const requestId = (block.metadata?.tool_call_id as string) || block.id
  if (!submitted && composerQuestionId === requestId) return null

  if (questions.length === 0) {
    // Fallback to content
    return (
      <div className="my-2 rounded-lg bg-indigo-900/10 border border-indigo-500/20 p-3">
        <p className="text-sm text-gray-300">{block.content}</p>
      </div>
    )
  }

  // Read-only mode: show the persisted response summary
  if (submitted && persistedSubmitted) {
    return (
      <div className="my-2 rounded-lg bg-emerald-900/10 border border-emerald-500/20 p-3 space-y-3">
        {questions.map((q, qIndex) => (
          <div key={qIndex} className="space-y-1.5">
            {/* Header chip + Question */}
            <div className="flex items-start gap-2">
              {q.header && (
                <span className="shrink-0 px-2 py-0.5 text-xs font-medium rounded bg-emerald-600/20 text-emerald-400">
                  {q.header}
                </span>
              )}
              <p className="text-sm text-gray-400">{q.question}</p>
            </div>

            {/* Options — read-only display */}
            <div className="flex flex-wrap gap-2">
              {q.options.map((opt, optIndex) => {
                // Check if this option was part of the persisted response
                const isSelected = persistedResponse.includes(opt.label)
                return (
                  <div
                    key={optIndex}
                    className={`
                      flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm
                      ${isSelected
                        ? 'bg-emerald-600/15 border border-emerald-500/30 text-emerald-300'
                        : 'bg-white/[0.02] border border-white/[0.04] text-gray-600'
                      }
                    `}
                  >
                    {/* Check icon for selected */}
                    <span className={`
                      w-3.5 h-3.5 flex items-center justify-center border
                      ${q.multiSelect ? 'rounded-sm' : 'rounded-full'}
                      ${isSelected
                        ? 'border-emerald-500 bg-emerald-600'
                        : 'border-gray-700'
                      }
                    `}>
                      {isSelected && (
                        <Check className="w-2.5 h-2.5 text-white" />
                      )}
                    </span>
                    <span className="flex flex-col items-start">
                      <span>{opt.label}</span>
                      {opt.description && (
                        <span className="text-xs text-gray-600">{opt.description}</span>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {/* Persisted response summary */}
        <div className="pt-2 border-t border-emerald-500/10">
          <p className="text-xs text-gray-500 flex items-center gap-1.5">
            <Check className="w-3 h-3 text-emerald-500" />
            {t('chatA-input.ask.answered')} <span className="text-gray-400">{persistedResponse}</span>
          </p>
        </div>
      </div>
    )
  }

  /**
   * The turn this question belonged to is over (or no one ever told us it is
   * not): the card is expired, and says so. `disabled` — a read-only mirror —
   * keeps its own rendering below, where the reason is printed under the card.
   */
  if (!submitted && ((!disabled && !awaitsPerson) || inComposer)) {
    return (
      <div className="my-2 rounded-lg bg-white/[0.02] border border-white/[0.06] p-3 space-y-3" data-testid="ask-question-expired">
        {questions.map((q, qIndex) => (
          <div key={qIndex} className="space-y-1.5">
            {/* Header chip + Question, kept readable: the user must still see what was asked */}
            <div className="flex items-start gap-2">
              {q.header && (
                <span className="shrink-0 px-2 py-0.5 text-xs font-medium rounded bg-white/[0.06] text-gray-400">
                  {q.header}
                </span>
              )}
              <p className="text-sm text-gray-400">{q.question}</p>
            </div>

            {/* Options — shown, disabled: there is nothing left to answer */}
            <div className="flex flex-wrap gap-2">
              {q.options.map((opt, optIndex) => (
                <button
                  key={optIndex}
                  type="button"
                  disabled
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-white/[0.02] border border-white/[0.04] text-gray-500 cursor-not-allowed"
                >
                  <span className={`
                    w-3.5 h-3.5 flex items-center justify-center border border-gray-700
                    ${q.multiSelect ? 'rounded-sm' : 'rounded-full'}
                  `} />
                  <span className="flex flex-col items-start">
                    <span>{opt.label}</span>
                    {opt.description && (
                      <span className="text-xs text-gray-600">{opt.description}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}

        {!disabled && <p className="text-xs text-gray-500 flex items-center gap-1.5">
          <Clock className="w-3 h-3 shrink-0" />
          {t('chatA-input.ask.expired')}
        </p>}
      </div>
    )
  }

  return (
    <div className="my-2 rounded-lg bg-indigo-900/10 border border-indigo-500/20 p-3 space-y-4">
      {questions.map((q, qIndex) => {
        const selected = selections.get(qIndex) || new Set()

        return (
          <div key={qIndex} className="space-y-2">
            {/* Header chip + Question */}
            <div className="flex items-start gap-2">
              {q.header && (
                <span className="shrink-0 px-2 py-0.5 text-xs font-medium rounded bg-indigo-600/30 text-indigo-300">
                  {q.header}
                </span>
              )}
              <p className="text-sm text-gray-200">{q.question}</p>
            </div>

            {/* Options */}
            <div className="flex flex-wrap gap-2">
              {q.options.map((opt, optIndex) => {
                const isSelected = selected.has(optIndex)

                return (
                  <button
                    key={optIndex}
                    onClick={() => toggleOption(qIndex, optIndex, q.multiSelect)}
                    disabled={isDisabled}
                    className={`
                      group flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors
                      ${isSelected
                        ? 'bg-indigo-600/20 border border-indigo-500/40 text-indigo-300'
                        : 'bg-white/[0.03] border border-white/[0.06] text-gray-300 hover:bg-white/[0.06]'
                      }
                      disabled:opacity-50 disabled:cursor-not-allowed
                    `}
                  >
                    {/* Radio/Checkbox indicator */}
                    <span className={`
                      w-3.5 h-3.5 flex items-center justify-center border transition-colors
                      ${q.multiSelect ? 'rounded-sm' : 'rounded-full'}
                      ${isSelected
                        ? 'border-indigo-500 bg-indigo-600'
                        : 'border-gray-500 group-hover:border-gray-400'
                      }
                    `}>
                      {isSelected && (
                        q.multiSelect ? (
                          <Check className="w-2.5 h-2.5 text-white" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )
                      )}
                    </span>
                    <span className="flex flex-col items-start">
                      <span>{opt.label}</span>
                      {opt.description && (
                        <span className="text-xs text-gray-500">{opt.description}</span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* Free text input + Submit button */}
      {!submitted && (
        <div className="flex gap-2 pt-2">
          <input
            type="text"
            value={freeText}
            onChange={(e) => setFreeText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && hasSelection && handleSubmit()}
            disabled={isDisabled}
            placeholder={t('chatA-input.ask.placeholder')}
            className="flex-1 px-3 py-1.5 text-sm bg-black/20 border border-white/[0.06] rounded-lg text-gray-200 placeholder-gray-600 focus:outline-none focus:border-indigo-500/40"
          />
          <button
            onClick={handleSubmit}
            disabled={isDisabled || !hasSelection}
            className="px-4 py-1.5 text-sm font-medium rounded-lg bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('chatA-input.ask.submit')}
          </button>
        </div>
      )}

      {sendFailed && !submitted && (
        <p role="alert" className="text-xs text-red-400">
          {t('chatA-input.ask.notSent')}
        </p>
      )}

      {/* Just-submitted summary (before metadata is persisted) */}
      {submitted && !persistedSubmitted && (
        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-xs text-gray-500">
            {t('chatA-input.ask.answered')} <span className="text-gray-400">{formatResponse()}</span>
          </p>
        </div>
      )}
    </div>
  )
}
