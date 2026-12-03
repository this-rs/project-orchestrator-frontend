import type { AskUserQuestion } from '@/types'

/** The current question, selected by the conversation rather than by this form. */
export interface ComposerQuestion {
  blockId: string
  requestId: string
  questions: AskUserQuestion[]
}

export type QuestionSelections = ReadonlyMap<number, ReadonlySet<number>>

/** Read the same question shape for the composer and history; absent choices mean free text. */
export function normalizeQuestions(raw: unknown): AskUserQuestion[] {
  if (!Array.isArray(raw) || !raw.length) return []
  const questions: AskUserQuestion[] = []
  for (const q of raw) {
    if (!q || typeof q.question !== 'string' || !q.question.trim()) return []
    const options = q.options ?? []
    if (!Array.isArray(options) || !options.every((o) => o && typeof o.label === 'string')) return []
    questions.push({
      question: q.question,
      ...(typeof q.header === 'string' ? { header: q.header } : {}),
      multiSelect: q.multiSelect === true,
      options: options.map((o) => ({ label: o.label, ...(typeof o.description === 'string' ? { description: o.description } : {}) })),
    })
  }
  return questions
}

/** Keep the existing wire format, ordering choices as shown rather than by click time. */
export function formatQuestionResponse(
  questions: readonly AskUserQuestion[],
  selections: QuestionSelections,
  freeText: string,
): string {
  const lines: string[] = []
  questions.forEach((question, questionIndex) => {
    const selected = selections.get(questionIndex)
    const labels = question.options
      .filter((_option, optionIndex) => selected?.has(optionIndex))
      .map((option) => option.label)
      .filter(Boolean)
    if (labels.length === 0) return
    const answer = labels.join(', ')
    lines.push(questions.length === 1 ? answer : `${question.header || question.question}: ${answer}`)
  })
  if (freeText.trim()) lines.push(freeText.trim())
  return lines.join('\n')
}
