import { describe, expect, it } from 'vitest'
import type { AskUserQuestion } from '@/types'
import { formatQuestionResponse, normalizeQuestions, type QuestionSelections } from './questionResponse'

const database: AskUserQuestion = {
  header: 'Database',
  question: 'Which database?',
  multiSelect: true,
  options: [{ label: 'Postgres' }, { label: 'SQLite' }, { label: 'Neo4j' }],
}

describe('normalizeQuestions', () => {
  it('keeps free-form questions without options and does not change the source', () => {
    const raw = [{ question: 'Explain the goal', header: 'Goal' }]
    expect(normalizeQuestions(raw)).toEqual([
      { question: 'Explain the goal', header: 'Goal', multiSelect: false, options: [] },
    ])
    expect(raw[0]).not.toHaveProperty('options')
    expect(normalizeQuestions([{ question: 'Explain the goal', options: null }])[0].options).toEqual([])
  })

  it('preserves valid labels and descriptions without inventing fields', () => {
    expect(normalizeQuestions([{ ...database, options: [{ label: 'Postgres', description: 'Shared', extra: 'ignored' }] }])).toEqual([
      { ...database, options: [{ label: 'Postgres', description: 'Shared' }] },
    ])
  })

  it.each([
    undefined, null, {}, [], ['not a question'],
    [{ question: '' }], [{ question: '   ' }],
    [{ question: 'Valid', options: {} }],
    [{ question: 'Valid', options: [null] }],
    [{ question: 'Valid', options: [{ label: 123 }] }],
    [database, { question: 123 }],
  ])('does not invent questions or option labels for malformed data: %j', (raw) => {
    expect(normalizeQuestions(raw)).toEqual([])
  })
})

describe('formatQuestionResponse', () => {
  it('uses option order, not click order, for a single question', () => {
    const selections: QuestionSelections = new Map([[0, new Set([2, 0])]])
    expect(formatQuestionResponse([database], selections, '')).toBe('Postgres, Neo4j')
    expect([...selections.get(0)!]).toEqual([2, 0])
  })

  it('prefixes multiple questions with their header or question, skipping unanswered choices', () => {
    const questions = [
      database,
      { ...database, header: '', question: 'Where should it run?', options: [{ label: 'Local' }] },
      { ...database, header: 'Unanswered' },
    ]
    const selections: QuestionSelections = new Map([[0, new Set([1])], [1, new Set([0])]])
    expect(formatQuestionResponse(questions, selections, '')).toBe('Database: SQLite\nWhere should it run?: Local')
  })

  it('appends the main textarea text once, trimmed, after the selected choices', () => {
    expect(formatQuestionResponse([database], new Map([[0, new Set([0])]]), '  Please keep backups.\n')).toBe('Postgres\nPlease keep backups.')
    expect(formatQuestionResponse([database], new Map(), '  Another database  ')).toBe('Another database')
  })

  it('returns an empty response when no choice or text was given', () => {
    expect(formatQuestionResponse([database], new Map(), ' \n ')).toBe('')
  })

  it('ignores selections that no longer belong to a question or option', () => {
    const selections: QuestionSelections = new Map([[0, new Set([-1, 0, 10])], [10, new Set([0])]])
    expect(formatQuestionResponse([database], selections, '')).toBe('Postgres')
  })
})
