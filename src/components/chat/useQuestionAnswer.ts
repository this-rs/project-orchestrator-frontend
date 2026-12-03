import { atom, useAtom, useStore } from 'jotai'
import { formatQuestionResponse, type ComposerQuestion, type QuestionSelections } from './questionResponse'

interface QuestionAnswer {
  key: string | null
  text: string
  selections: QuestionSelections
  submitted: boolean
  sendFailed: boolean
}

const emptyAnswer = (key: string | null): QuestionAnswer => ({ key, text: '', selections: new Map(), submitted: false, sendFailed: false })

// Private atoms live in the enclosing Jotai store: a layout remount preserves
// answers, while a different application/store never sees or latches them.
const questionAnswersAtom = atom<ReadonlyMap<string, QuestionAnswer>>(new Map())
const deliveredAnswersAtom = atom<ReadonlySet<string>>(new Set<string>())

/** A question owns its answer; it never borrows or clears the ordinary message draft. */
export function useQuestionAnswer(
  question: ComposerQuestion | null | undefined,
  sessionId: string | null | undefined,
  onRespond?: (requestId: string, response: string) => boolean | void,
) {
  // A history replay rebuilds block ids; the protocol's request id is the
  // stable identity (and is already the block fallback when no tool id exists).
  const key = question ? JSON.stringify([sessionId ?? null, question.requestId]) : null
  // Navigating to another conversation/question must not overwrite an unfinished
  // answer, or forget that an earlier answer was already delivered.
  const [stored, setStored] = useAtom(questionAnswersAtom)
  const store = useStore()
  const answer = (key ? stored.get(key) : undefined) ?? emptyAnswer(key)
  const response = question ? formatQuestionResponse(question.questions, answer.selections, answer.text) : ''

  const update = (change: (current: QuestionAnswer) => QuestionAnswer) => {
    if (!key) return
    setStored((prev) => {
      const current = prev.get(key) ?? emptyAnswer(key)
      const next = change(current)
      return next === current ? prev : new Map(prev).set(key, next)
    })
  }

  const setText = (text: string) => update((current) =>
    current.submitted ? current : { ...current, text, sendFailed: false },
  )

  const toggle = (questionIndex: number, optionIndex: number, multiSelect: boolean) => update((current) => {
    if (current.submitted) return current
    const selections = new Map(current.selections)
    const selected = new Set(selections.get(questionIndex))
    if (multiSelect) {
      if (selected.has(optionIndex)) selected.delete(optionIndex)
      else selected.add(optionIndex)
      selections.set(questionIndex, selected)
    } else selections.set(questionIndex, new Set([optionIndex]))
    return { ...current, selections, sendFailed: false }
  })

  const submit = () => {
    if (!question || !key || !onRespond || answer.submitted || store.get(deliveredAnswersAtom).has(key) || !response) return
    if (onRespond(question.requestId, response) === false) {
      update((current) => ({ ...current, sendFailed: true }))
      return
    }
    // A synchronous, store-scoped latch also covers stale handlers and remounts
    // before React has rendered the submitted state.
    store.set(deliveredAnswersAtom, (prev) => new Set(prev).add(key))
    update((current) => ({ ...current, sendFailed: false, submitted: true }))
  }

  return { ...answer, setText, toggle, submit, canSubmit: !!onRespond && !!response && !answer.submitted }
}
