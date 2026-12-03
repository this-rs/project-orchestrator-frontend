import '@testing-library/jest-dom/vitest'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { I18nContext } from '@/i18n/context'
import { createTranslator } from '@/i18n/translate'
import french from '@/i18n/messages/fr/chatA-input'
import { QuestionComposer } from './QuestionComposer'
import type { ComposerQuestion, QuestionSelections } from './questionResponse'

const question: ComposerQuestion = {
  blockId: 'block-1',
  requestId: 'request-1',
  questions: [{
    header: 'Database',
    question: 'Which database should we use?',
    multiSelect: false,
    options: [
      { label: 'Postgres', description: 'A shared relational database' },
      { label: 'SQLite', description: 'A local file' },
    ],
  }],
}

describe('QuestionComposer', () => {
  it('shows a labelled radio group and descriptions, without a second text field or submit', () => {
    const onToggle = vi.fn()
    render(<QuestionComposer question={question} selections={new Map()} onToggle={onToggle} />)
    const group = screen.getByRole('group', { name: /Which database should we use/ })
    expect(screen.getByText('Question for you')).toBeVisible()
    expect(screen.getByText('Choose an option, or write your answer below.')).toBeVisible()
    const postgres = within(group).getByRole('radio', { name: 'Postgres' })
    expect(postgres).toHaveAccessibleDescription('A shared relational database')
    expect(postgres).not.toBeChecked()
    fireEvent.click(postgres)
    expect(onToggle).toHaveBeenCalledWith(0, 0, false)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(document.querySelector('form')).toBeNull()
  })

  it('keeps question groups separate, numbers them, and supports multiple selections', () => {
    const onToggle = vi.fn()
    const multiple: ComposerQuestion = {
      ...question,
      questions: [
        ...question.questions,
        { question: 'Which checks?', multiSelect: true, options: [{ label: 'Unit tests' }, { label: 'Lint' }] },
      ],
    }
    const selections: QuestionSelections = new Map([[0, new Set([1])], [1, new Set([0, 1])]])
    render(<QuestionComposer question={multiple} selections={selections} onToggle={onToggle} />)
    const groups = screen.getAllByRole('group')
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getByText('Question 1 of 2')).toBeVisible()
    expect(within(groups[1]).getByText('Question 2 of 2')).toBeVisible()
    expect(screen.getByRole('radio', { name: 'SQLite' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Unit tests' })).toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lint' }))
    expect(onToggle).toHaveBeenCalledWith(1, 1, true)
  })

  it('reads selected state from its parent and disables all choices when blocked', () => {
    const onToggle = vi.fn()
    const { rerender } = render(<QuestionComposer question={question} selections={new Map()} onToggle={onToggle} />)
    rerender(<QuestionComposer question={question} selections={new Map([[0, new Set([1])]])} onToggle={onToggle} disabled />)
    expect(screen.getByRole('radio', { name: 'SQLite' })).toBeChecked()
    for (const input of screen.getAllByRole('radio')) expect(input).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Postgres' }))
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('uses unique ids and radio group names even when two copies show the same request', () => {
    render(<>
      <QuestionComposer question={question} selections={new Map()} onToggle={vi.fn()} />
      <QuestionComposer question={question} selections={new Map()} onToggle={vi.fn()} />
    </>)
    const inputs = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(new Set(inputs.map((input) => input.id)).size).toBe(4)
    expect(inputs.every((input) => input.labels?.length === 1)).toBe(true)
    expect(inputs[0].name).toBe(inputs[1].name)
    expect(inputs[0].name).not.toBe(inputs[2].name)
  })

  it('bounds option scrolling for the mobile dock and wraps long labels in at most two columns', () => {
    render(<QuestionComposer question={question} selections={new Map()} onToggle={vi.fn()} />)
    const scroll = screen.getByTestId('question-composer-options')
    expect(scroll.className).toContain('max-h-')
    expect(scroll.className).toContain('overflow-y-auto')
    const group = screen.getByRole('group', { name: /Which database should we use/ })
    const grid = group.querySelector('.grid')!
    expect(grid.className).toContain('grid-cols-1')
    expect(grid.className).toContain('sm:grid-cols-2')
    expect(screen.getByRole('radio', { name: 'Postgres' }).closest('label')?.className).toContain('break-words')
  })

  it('presents the hint and numbered questions in French too', () => {
    const translator = createTranslator('fr', { 'chatA-input': french })
    render(
      <I18nContext.Provider value={{ ...translator, requested: 'fr', setLocale: vi.fn() }}>
        <QuestionComposer question={{ ...question, questions: [...question.questions, ...question.questions] }} selections={new Map()} onToggle={vi.fn()} />
      </I18nContext.Provider>,
    )
    expect(screen.getByText('Une question pour vous')).toBeVisible()
    expect(screen.getByText('Choisissez une option, ou écrivez votre réponse ci-dessous.')).toBeVisible()
    expect(screen.getByText('Question 2 sur 2')).toBeVisible()
  })
})
