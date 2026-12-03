import { useId } from 'react'
import { useT } from '@/i18n'
import type { ComposerQuestion, QuestionSelections } from './questionResponse'

interface QuestionComposerProps {
  question: ComposerQuestion
  selections: QuestionSelections
  onToggle: (questionIndex: number, optionIndex: number, multiSelect: boolean) => void
  disabled?: boolean
}

/** Choices inside the main composer; text and submission belong to its textarea. */
export function QuestionComposer({ question, selections, onToggle, disabled = false }: QuestionComposerProps) {
  const { t } = useT()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const hintId = `${baseId}-hint`

  return (
    <section aria-labelledby={titleId} aria-describedby={hintId} className="min-w-0 px-3 pt-3 pb-2">
      <div className="mb-3 space-y-1">
        <h3 id={titleId} className="text-xs font-medium text-indigo-300">{t('chatA-input.ask.composerTitle')}</h3>
        <p id={hintId} className="text-xs leading-5 text-gray-400">{t('chatA-input.ask.composerHint')}</p>
      </div>
      <div className="max-h-[min(40dvh,20rem)] space-y-4 overflow-y-auto overscroll-contain pr-1" data-testid="question-composer-options">
        {question.questions.map((item, questionIndex) => (
          <fieldset key={questionIndex} disabled={disabled} aria-describedby={hintId} className="min-w-0">
            <legend className="mb-2 w-full min-w-0 text-sm leading-5 text-gray-200 [overflow-wrap:anywhere]">
              {question.questions.length > 1 && (
                <span className="mb-1 block text-[10px] font-medium text-gray-400">
                  {t('chatA-input.ask.questionCount', { index: questionIndex + 1, total: question.questions.length })}
                </span>
              )}
              <span className="flex flex-wrap items-start gap-2">
                {item.header && <span className="rounded bg-indigo-400/10 px-1.5 py-0.5 text-xs font-medium text-indigo-300">{item.header}</span>}
                <span className="min-w-0 flex-1">{item.question}</span>
              </span>
            </legend>
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              {item.options.map((option, optionIndex) => {
                const inputId = `${baseId}-${questionIndex}-${optionIndex}`
                const labelId = `${inputId}-label`
                const descriptionId = `${inputId}-description`
                const checked = selections.get(questionIndex)?.has(optionIndex) ?? false
                return (
                  <label
                    key={optionIndex}
                    htmlFor={inputId}
                    className={`flex min-h-11 min-w-0 items-start gap-2.5 rounded-lg border p-2.5 break-words [overflow-wrap:anywhere] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400 ${checked ? 'border-indigo-400/40 bg-indigo-400/10' : 'border-white/[0.08] bg-white/[0.02]'} ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-indigo-400/30 hover:bg-indigo-400/[0.06]'}`}
                  >
                    <input
                      id={inputId}
                      name={`${baseId}-${questionIndex}`}
                      type={item.multiSelect ? 'checkbox' : 'radio'}
                      checked={checked}
                      onChange={() => { if (!disabled) onToggle(questionIndex, optionIndex, item.multiSelect) }}
                      aria-labelledby={labelId}
                      aria-describedby={option.description ? descriptionId : undefined}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-400"
                    />
                    <span className="min-w-0 space-y-0.5">
                      <span id={labelId} className="block text-sm leading-5 text-gray-200">{option.label}</span>
                      {option.description && <span id={descriptionId} className="block text-xs leading-5 text-gray-400">{option.description}</span>}
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  )
}
